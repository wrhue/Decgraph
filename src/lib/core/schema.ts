import { isScalar, parseDocument } from 'yaml';
import { callsFn, collectRefs, evaluate, ExprError, isDate, parseExpr, templateExprs, type Expr, type Ref } from './expr';
import type {
	AnswerType,
	EdgeDef,
	NodeDef,
	Option,
	ParamDef,
	ParamType,
	Problem,
	Scalar,
	Schema,
	VarDef
} from './types';

export const UID_RE = /^[a-z][a-z0-9_]*$/;
export const VERSION_RE = /^[A-Za-z0-9.]+$/;
// constructor は、JavaScript のオブジェクトが初めから持つ名前。回答を id で引くときに取り違える
const RESERVED = new Set(['true', 'false', 'else', 'contains', 'and', 'or', 'not', 'constructor']);
const NODE_TYPES = ['start', 'question', 'match', 'merge', 'count', 'interrupt', 'result'];
const ANSWER_TYPES: AnswerType[] = ['text', 'number', 'boolean', 'select', 'multi_select', 'date'];
const PARAM_TYPES: ParamType[] = ['text', 'number', 'boolean'];
const UID_HINT = '英小文字で始まる snake_case(a-z, 0-9, _)';

/** ノードの uid やパラメーター名として使えない理由。使えるなら null(入力欄の検証と共通) */
export function uidProblem(name: string): string | null {
	if (!UID_RE.test(name)) return '英小文字で始まる a-z, 0-9, _ の名前にしてください';
	if (RESERVED.has(name)) return '予約語は使えません';
	return null;
}

export interface ParseResult {
	/** YAMLとして読めなかったときだけ null。エラーがあっても読めた範囲で返す */
	schema: Schema | null;
	problems: Problem[];
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isScalarValue = (v: unknown): v is Scalar =>
	typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

/** 文中の {{ 式 }}(判定の文でだけ計算される) */
const HAS_TEMPLATE = /\{\{.+?\}\}/;
/** 文字列・数値・真偽値を文字にする(`label: 2026` のように数字だけ書いても文として読む) */
const asText = (v: unknown): string | undefined => (isScalarValue(v) ? String(v) : undefined);

/** 2 つの名前の違い(編集距離)。打ち間違いの候補を出すのに使う */
function distance(a: string, b: string): number {
	const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
	for (let j = 1; j <= b.length; j++) d[0][j] = j;
	for (let i = 1; i <= a.length; i++) {
		for (let j = 1; j <= b.length; j++) {
			d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		}
	}
	return d[a.length][b.length];
}

/**
 * 使えないキーの説明。打ち間違いは黙って無視されるので知らせる(スキーマYAMLとテストケースYAMLで共通)。
 * 使えるキーだけなら空の配列
 */
export function unknownKeys(rec: Record<string, unknown>, allowed: readonly string[], where: string): string[] {
	return Object.keys(rec)
		.filter((k) => !allowed.includes(k))
		.map((k) => {
			// 短い名前は 1〜2 文字違うだけで別のキーに届いてしまうので、候補を出さない
			const limit = k.length <= 2 ? 0 : k.length <= 4 ? 1 : 2;
			const near = allowed.find((a) => distance(a, k) <= limit);
			const hint = near ? `「${near}」の打ち間違いではありませんか?` : `使えるキー: ${allowed.join(', ')}`;
			return `${where}: 「${k}」というキーは使えないため、無視されます(${hint})`;
		});
}

const TOP_KEYS = ['id', 'version', 'title', 'strict', 'params', 'vars', 'nodes', 'edges'];
const NODE_KEYS = ['id', 'type', 'label', 'description', 'pos'];
const TYPE_KEYS: Record<string, string[]> = {
	question: ['help', 'answer', 'options', 'required', 'min', 'max', 'pattern'],
	count: ['var', 'by', 'set'],
	interrupt: ['when']
};

export function outEdges(schema: Schema, id: string): EdgeDef[] {
	return schema.edges.filter((e) => e.from === id);
}

export function inEdges(schema: Schema, id: string): EdgeDef[] {
	return schema.edges.filter((e) => e.to === id);
}

/** id の上流(祖先)にあるノードid。id 自身は含まない */
export function ancestors(schema: Schema, id: string): Set<string> {
	const seen = new Set<string>();
	const queue = [id];
	while (queue.length) {
		const cur = queue.pop()!;
		for (const e of schema.edges) {
			if (e.to === cur && !seen.has(e.from)) {
				seen.add(e.from);
				queue.push(e.from);
			}
		}
	}
	seen.delete(id);
	return seen;
}

function reachable(schema: Schema, from: string, skip?: string): Set<string> {
	const seen = new Set<string>([from]);
	const queue = [from];
	while (queue.length) {
		const cur = queue.pop()!;
		for (const e of schema.edges) {
			if (e.from === cur && e.to !== skip && !seen.has(e.to)) {
				seen.add(e.to);
				queue.push(e.to);
			}
		}
	}
	return seen;
}

/**
 * 分岐 id から先で、どの枝を選んでも必ず通る最初のノード(合流点)と、
 * そこまでの枝の中にあるノード。枝が別々の終わりへ向かい合流しないなら null。
 */
export function mergePoint(schema: Schema, id: string): { at: string; between: Set<string> } | null {
	const hasOut = new Set(schema.edges.map((e) => e.from));
	const after = reachable(schema, id);
	after.delete(id);
	// c を通らずに行き止まり(判定など)へ着けないなら、c はどの枝でも必ず通る
	const musts = [...after].filter((c) => {
		const without = reachable(schema, id, c);
		return ![...without].some((n) => n !== id && !hasOut.has(n));
	});
	if (!musts.length) return null;
	// 必ず通るノードは一列に並ぶ。いちばん手前のものは、残りすべてへ行ける
	const reach = new Map(musts.map((c) => [c, reachable(schema, c)]));
	const at = musts.reduce((a, b) => (reach.get(a)!.size >= reach.get(b)!.size ? a : b));
	const between = reachable(schema, id, at);
	between.delete(id);
	return { at, between };
}

/** 閉路に含まれる(=トポロジカル順に並べられない)ノードid */
function nodesInCycle(schema: Schema): string[] {
	const indeg = new Map(schema.nodes.map((n) => [n.id, 0]));
	for (const e of schema.edges) indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
	const queue = [...indeg].filter(([, d]) => d === 0).map(([id]) => id);
	while (queue.length) {
		const cur = queue.pop()!;
		indeg.delete(cur);
		for (const e of schema.edges) {
			if (e.from !== cur || !indeg.has(e.to)) continue;
			const d = indeg.get(e.to)! - 1;
			indeg.set(e.to, d);
			if (d === 0) queue.push(e.to);
		}
	}
	return [...indeg.keys()];
}

export function parseSchema(text: string): ParseResult {
	const problems: Problem[] = [];
	const err = (message: string, at: Partial<Problem> = {}) =>
		void problems.push({ level: 'error', message, ...at });
	const warn = (message: string, at: Partial<Problem> = {}) =>
		void problems.push({ level: 'warning', message, ...at });

	const doc = parseDocument(text);
	if (doc.errors.length) {
		for (const e of doc.errors) err(`YAML構文エラー: ${e.message.split('\n')[0]}`);
		return { schema: null, problems };
	}
	const raw: unknown = doc.toJS();
	if (!isRec(raw)) {
		err('スキーマが空か、マッピング(key: value)になっていません');
		return { schema: null, problems };
	}

	const keys = (rec: Rec, allowed: readonly string[], where: string, at: Partial<Problem> = {}) =>
		unknownKeys(rec, allowed, where).forEach((m) => warn(m, at));
	keys(raw, TOP_KEYS, 'スキーマ');

	const id = typeof raw.id === 'string' ? raw.id : '';
	if (!UID_RE.test(id)) err(`id(グラフ名)は${UID_HINT}で指定してください`);

	// `version: 1.20` はYAMLでは数値 1.2 になってしまうので、書かれた通りの文字列を使う
	const vNode = doc.get('version', true);
	const version = isScalar(vNode)
		? typeof vNode.value === 'string'
			? vNode.value
			: (vNode.source ?? String(vNode.value ?? ''))
		: '';
	if (!VERSION_RE.test(version)) err('version は英数字と「.」だけで指定してください(例: 1.2.0, sn2023.398)');

	if (raw.strict !== undefined && typeof raw.strict !== 'boolean') {
		err('strict は true か false で指定してください');
	}

	// --- params
	const params: ParamDef[] = [];
	if (raw.params !== undefined && raw.params !== null && !isRec(raw.params)) {
		err('params は「名前: { type, default }」のマッピングで指定してください');
	}
	for (const [name, def] of Object.entries(isRec(raw.params) ? raw.params : {})) {
		if (!UID_RE.test(name)) {
			err(`パラメーター名「${name}」が不正です。${UID_HINT}にしてください`);
			continue;
		}
		// 条件式の中で演算子や定数と区別できなくなる
		if (RESERVED.has(name)) {
			err(`「${name}」は予約語なのでパラメーター名に使えません`);
			continue;
		}
		if (!isRec(def)) {
			err(`パラメーター「${name}」は { type, default } の形で指定してください`);
			continue;
		}
		keys(def, ['type', 'default', 'label'], `パラメーター「${name}」`);
		let type = def.type as ParamType;
		if (!PARAM_TYPES.includes(type)) {
			err(`パラメーター「${name}」の type は ${PARAM_TYPES.join(' / ')} のいずれかです`);
			type = 'text';
		}
		let dflt: Scalar | null = null;
		if (def.default !== undefined && def.default !== null) {
			const want = type === 'text' ? 'string' : type;
			if (typeof def.default === want) dflt = def.default as Scalar;
			else err(`パラメーター「${name}」の default が type(${type})と合っていません`);
		}
		params.push({
			name,
			type,
			default: dflt,
			label: asText(def.label)
		});
	}

	// --- vars(グラフのプライベート変数)
	const vars: VarDef[] = [];
	if (raw.vars !== undefined && raw.vars !== null && !isRec(raw.vars)) {
		err('vars は「名前: { default, label }」のマッピングで指定してください');
	}
	for (const [name, def] of Object.entries(isRec(raw.vars) ? raw.vars : {})) {
		if (!UID_RE.test(name)) {
			err(`変数名「${name}」が不正です。${UID_HINT}にしてください`);
			continue;
		}
		// `risk: 0` の省略形も許す
		const d = isRec(def) ? def : { default: def };
		keys(d, ['default', 'label'], `変数「${name}」`);
		if (d.default !== undefined && d.default !== null && typeof d.default !== 'number') {
			err(`変数「${name}」の default は数値で指定してください`);
		}
		vars.push({
			name,
			default: typeof d.default === 'number' ? d.default : 0,
			label: asText(d.label)
		});
	}

	// --- nodes
	const nodes: NodeDef[] = [];
	const byId = new Map<string, NodeDef>();
	if (!Array.isArray(raw.nodes)) err('nodes は配列で指定してください');
	(Array.isArray(raw.nodes) ? raw.nodes : []).forEach((n: unknown, i: number) => {
		if (!isRec(n)) return err(`nodes[${i}] がマッピングになっていません`);
		const nid = typeof n.id === 'string' ? n.id : '';
		if (!UID_RE.test(nid)) {
			return err(`nodes[${i}] の id「${String(n.id ?? '')}」が不正です。${UID_HINT}にしてください`);
		}
		if (RESERVED.has(nid)) return err(`「${nid}」は予約語なので id に使えません`);
		if (byId.has(nid)) return err(`id「${nid}」が重複しています`, { node: nid });
		const type = n.type;
		if (!NODE_TYPES.includes(type as string)) {
			return err(`「${nid}」の type は ${NODE_TYPES.join(' / ')} のいずれかです`);
		}
		keys(n, [...NODE_KEYS, ...(TYPE_KEYS[type as string] ?? [])], `「${nid}」`, { node: nid });
		for (const k of ['label', 'description', 'help'] as const) {
			if (n[k] != null && !isScalarValue(n[k])) err(`「${nid}」の ${k} は文字で指定してください`, { node: nid });
		}
		if (n.required !== undefined && typeof n.required !== 'boolean') {
			err(`「${nid}」の required は true か false で指定してください`, { node: nid });
		}
		const node: NodeDef = {
			id: nid,
			type: type as NodeDef['type'],
			label: asText(n.label),
			description: asText(n.description),
			required: n.required !== false
		};
		if (n.pos !== undefined) {
			const p = n.pos;
			if (Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v))) {
				node.pos = [p[0], p[1]];
			} else {
				err(`「${nid}」の pos は [x, y] の数値2つで指定してください`, { node: nid });
			}
		}
		if (type === 'result' && !node.label) {
			err(`判定「${nid}」には label(判定の名前)が必要です`, { node: nid });
		}
		if (type === 'result') {
			for (const t of templateExprs(`${node.label ?? ''}\n${node.description ?? ''}`)) {
				if (t.error) err(`判定「${nid}」: {{ ${t.src} }} が読めません。${t.error}`, { node: nid });
			}
		}
		if (type === 'count') {
			node.var = typeof n.var === 'string' ? n.var : undefined;
			if (!node.var) err(`加算「${nid}」には var(増やす変数名)が必要です`, { node: nid });
			// by は「足す量」、set は「入れる値」。どちらか一方だけ書ける
			if (n.by !== undefined && n.set !== undefined) {
				err(`加算「${nid}」: by と set は同時に書けません`, { node: nid });
			}
			const key = n.set !== undefined ? 'set' : 'by';
			const src = n[key];
			if (typeof src === 'string' || (key === 'set' && typeof src === 'number')) {
				node.byText = String(src).trim();
				node.assign = key === 'set';
				try {
					node.byExpr = parseExpr(node.byText);
				} catch (ex) {
					if (!(ex instanceof ExprError)) throw ex;
					err(`加算「${nid}」: ${key} の式「${node.byText}」が読めません。${ex.message}`, { node: nid });
				}
			} else if (src !== undefined && typeof src !== 'number') {
				err(`加算「${nid}」の ${key} は数値か式で指定してください`, { node: nid });
			}
			node.by = typeof n.by === 'number' ? n.by : 1;
		}
		if (type === 'interrupt') {
			node.when = isScalarValue(n.when) ? String(n.when).trim() : undefined;
			if (!node.when) {
				err(`割り込み「${nid}」には when(割り込む条件)が必要です`, { node: nid });
			} else {
				try {
					node.expr = parseExpr(node.when);
				} catch (ex) {
					if (!(ex instanceof ExprError)) throw ex;
					err(`割り込み「${nid}」: 条件式「${node.when}」が読めません。${ex.message}`, { node: nid });
				}
			}
		}
		if (type === 'question') {
			node.help = asText(n.help);
			node.answer = n.answer as AnswerType;
			if (!ANSWER_TYPES.includes(node.answer)) {
				err(`「${nid}」の answer は ${ANSWER_TYPES.join(' / ')} のいずれかです`, { node: nid });
				node.answer = 'text';
			}
			if (n.options !== undefined && node.answer !== 'select' && node.answer !== 'multi_select') {
				warn(`「${nid}」: options は select / multi_select の設問にだけ書けます。${node.answer} の設問では無視されます`, { node: nid });
			}
			if (node.answer === 'select' || node.answer === 'multi_select') {
				const options: Option[] = [];
				for (const o of Array.isArray(n.options) ? n.options : []) {
					if (typeof o === 'string' || typeof o === 'number') {
						options.push({ value: o, label: String(o) });
					} else if (isRec(o) && (typeof o.value === 'string' || typeof o.value === 'number')) {
						keys(o, ['value', 'label', 'help', 'data'], `「${nid}」の選択肢「${o.value}」`, { node: nid });
						const data = isRec(o.data) ? Object.entries(o.data) : [];
						if (o.data !== undefined && (!isRec(o.data) || data.some(([, v]) => !isScalarValue(v)))) {
							err(`「${nid}」の選択肢「${o.value}」の data は「名前: 値」のマッピングにしてください`, { node: nid });
						}
						const scalars = data.filter((d): d is [string, Scalar] => isScalarValue(d[1]));
						options.push({
							value: o.value,
							label: String(o.label ?? o.value),
							...(typeof o.help === 'string' && { help: o.help }),
							...(scalars.length > 0 && { data: Object.fromEntries(scalars) })
						});
					} else {
						err(`「${nid}」の options に不正な要素があります`, { node: nid });
					}
				}
				if (!options.length) err(`「${nid}」には options が1つ以上必要です`, { node: nid });
				// 同じ value が 2 つあると、どちらを選んだか区別できない
				const dup = options.map((o) => o.value).filter((v, i, all) => all.indexOf(v) !== i);
				if (dup.length) err(`「${nid}」の選択肢の value「${[...new Set(dup)].join('、')}」が重複しています`, { node: nid });
				node.options = options;
			}
			// 入力のチェック
			for (const k of ['min', 'max'] as const) {
				const v = n[k];
				if (v === undefined) continue;
				const ok =
					node.answer === 'number'
						? typeof v === 'number'
						: node.answer === 'date' && isDate(v);
				if (ok) node[k] = v as number | string;
				else err(`「${nid}」の ${k} は、number の設問では数値、date の設問では実在する日付(YYYY-MM-DD)で指定してください`, { node: nid });
			}
			if (typeof node.min === typeof node.max && node.min !== undefined && node.min > node.max!) {
				err(`「${nid}」の min が max より大きくなっています`, { node: nid });
			}
			if (n.pattern !== undefined) {
				if (node.answer !== 'text' || typeof n.pattern !== 'string') {
					err(`「${nid}」の pattern は、text の設問に正規表現の文字列で指定してください`, { node: nid });
				} else {
					try {
						new RegExp(n.pattern);
						node.pattern = n.pattern;
					} catch {
						err(`「${nid}」の pattern「${n.pattern}」が正規表現として読めません`, { node: nid });
					}
				}
			}
		}
		// {{ 式 }} が計算されるのは判定の文だけ。ほかの場所に書くと、そのまま表示される
		if (type !== 'result') {
			const texts = [node.label, node.description, node.help, ...(node.options ?? []).flatMap((o) => [o.label, o.help])];
			if (texts.some((t) => t && HAS_TEMPLATE.test(t))) {
				warn(`「${nid}」: {{ }} が計算されるのは判定(result)の label と description だけです。ここではそのまま表示されます`, { node: nid });
			}
		}
		nodes.push(node);
		byId.set(nid, node);
	});

	// --- edges
	const edges: EdgeDef[] = [];
	if (raw.edges !== undefined && raw.edges !== null && !Array.isArray(raw.edges)) {
		err('edges は配列で指定してください');
	}
	(Array.isArray(raw.edges) ? raw.edges : []).forEach((e: unknown, i: number) => {
		if (!isRec(e)) return err(`edges[${i}] がマッピングになっていません`);
		const from = String(e.from ?? '');
		const to = String(e.to ?? '');
		if (!byId.has(from)) return err(`edges[${i}]: from「${from}」というノードはありません`);
		if (!byId.has(to)) return err(`edges[${i}]: to「${to}」というノードはありません`);
		// グラフ上で、線と出どころのノードの両方に印を付ける
		const at = { edge: i, node: from };
		keys(e, ['from', 'to', 'when'], `${from} → ${to}`, at);
		const when = isScalarValue(e.when) ? String(e.when).trim() : undefined;
		const edge: EdgeDef = { index: i, from, to, when, isElse: when === 'else' };
		const name = `${from} → ${to}`;
		if (byId.get(to)!.type === 'start') err(`${name}: start ノードには線を入れられません`, at);
		if (byId.get(to)!.type === 'interrupt') {
			err(`${name}: 割り込みノードには線を入れられません。条件を満たすと、どこからでも飛んできます`, at);
		}
		if (byId.get(from)!.type === 'match') {
			if (when === undefined || when === '') {
				err(`${name}: match から出る線には when が必要です(それ以外すべてなら when: else)`, at);
			} else if (!edge.isElse) {
				try {
					edge.expr = parseExpr(when);
				} catch (ex) {
					if (!(ex instanceof ExprError)) throw ex;
					err(`${name}: 条件式「${when}」が読めません。${ex.message}`, at);
				}
			}
		} else if (when !== undefined) {
			err(`${name}: when を書けるのは match から出る線だけです`, at);
		}
		edges.push(edge);
	});

	const schema: Schema = {
		id,
		version,
		title: typeof raw.title === 'string' ? raw.title : undefined,
		strict: raw.strict === true,
		params,
		vars,
		nodes,
		edges
	};
	validateGraph(schema, err, warn);
	return { schema, problems };
}

type Report = (message: string, at?: Partial<Problem>) => void;

function validateGraph(schema: Schema, err: Report, warn: Report) {
	const byId = new Map(schema.nodes.map((n) => [n.id, n]));
	const paramNames = new Set(schema.params.map((p) => p.name));
	const varNames = new Set(schema.vars.map((v) => v.name));
	const interrupts = schema.nodes.filter((n) => n.type === 'interrupt');

	/**
	 * 条件式の参照を調べる。$変数 と パラメーターはここで検証を済ませて null を返し、
	 * ノードへの参照だったときだけ、そのノードを返す(設問かどうか・上流かどうかは呼び出し側で調べる)。
	 */
	const checkRef = (ref: Ref, where: string, at: Partial<Problem>): NodeDef | null => {
		if (ref.kind === 'var') {
			if (!varNames.has(ref.name)) err(`${where}: 変数「$${ref.name}」は vars に定義されていません`, at);
			return null;
		}
		if (ref.kind === 'param') {
			if (ref.graph !== null && ref.graph !== schema.id) {
				err(`${where}: 「${ref.graph}::${ref.name}」のグラフ名がこのスキーマの id(${schema.id})と違います`, at);
			} else if (!paramNames.has(ref.name)) {
				err(`${where}: パラメーター「${ref.name}」は定義されていません`, at);
			}
			return null;
		}
		const node = byId.get(ref.name);
		if (node) return node;
		if (paramNames.has(ref.name)) {
			warn(`${where}: パラメーターは「::${ref.name}」と書いてください(「${ref.name}」だけでも動きます)`, at);
		} else {
			err(`${where}: 「${ref.name}」というノードもパラメーターもありません`, at);
		}
		return null;
	};

	const starts = schema.nodes.filter((n) => n.type === 'start');
	if (starts.length === 0) err('start ノードが1つ必要です');
	for (const s of starts.slice(1)) err('start ノードは1つだけにしてください', { node: s.id });

	for (const n of schema.nodes) {
		const outs = outEdges(schema, n.id);
		if (n.type === 'result' && outs.length > 0) {
			err(`判定「${n.id}」から線は出せません。判定に着いたら終了します`, { node: n.id });
		} else if (n.type !== 'match' && outs.length > 1) {
			err(`「${n.id}」から線が${outs.length}本出ています。分岐できるのは match だけです`, { node: n.id });
		}
		if (n.type === 'match') {
			if (outs.length === 0) warn(`match「${n.id}」から線が出ていません`, { node: n.id });
			const elseAt = outs.findIndex((e) => e.isElse);
			if (elseAt >= 0 && elseAt < outs.length - 1) {
				warn(`match「${n.id}」: else より後の枝には進みません`, { node: n.id });
			}
		}
		if (n.type === 'merge') {
			const ins = inEdges(schema, n.id).length;
			if (ins < 2) warn(`合流「${n.id}」に入る線が${ins}本です。合流は2本以上をまとめるときに使います`, { node: n.id });
			if (outs.length === 0) warn(`合流「${n.id}」から線が出ていません`, { node: n.id });
		}
		if (n.type === 'count' && n.var && !varNames.has(n.var)) {
			err(`加算「${n.id}」: 変数「${n.var}」は vars に定義されていません`, { node: n.id });
		}
		if (n.type === 'interrupt') {
			if (outs.length === 0) warn(`割り込み「${n.id}」から線が出ていません`, { node: n.id });
			// パラメーターしだいで変わるものは除く。変数だけの条件は、はじめの値で成り立つかがわかる
			const vars = Object.fromEntries(schema.vars.map((v) => [v.name, v.default]));
			if (n.expr && collectRefs(n.expr).every((r) => r.kind === 'var') && evaluate(n.expr, { answers: {}, params: {}, nodeIds: new Set(), vars })) {
				warn(`割り込み「${n.id}」は、変数のはじめの値のままで条件を満たすため、開始直後に必ず起きます`, { node: n.id });
			}
			// 割り込みはどこからでも起きるので、どの設問を通ったかは分からない
			const where = `割り込み「${n.id}」`;
			for (const ref of n.expr ? collectRefs(n.expr) : []) {
				if (checkRef(ref, where, { node: n.id })) {
					err(`${where}: 条件では設問「${ref.name}」を参照できません。$変数 か ::パラメーター を使ってください`, { node: n.id });
				}
			}
		}
		if (paramNames.has(n.id)) {
			warn(`「${n.id}」はパラメーター名と同じです。式中の ${n.id} はノードを、::${n.id} はパラメーターを指します`, {
				node: n.id
			});
		}
	}

	const cyclic = nodesInCycle(schema);
	if (cyclic.length) {
		err(`閉路があります(${cyclic.join(', ')})。線は上流から下流への一方向だけにしてください`);
		return;
	}
	if (starts.length !== 1) return;
	const start = starts[0].id;

	// 判定を使うスキーマでは、判定に着かずに終わる道は書き忘れの可能性が高い
	if (schema.nodes.some((n) => n.type === 'result')) {
		for (const n of schema.nodes) {
			if (n.type !== 'result' && outEdges(schema, n.id).length === 0) {
				warn(`「${n.id}」の先に線がないため、判定を出さずに終了します`, { node: n.id });
			}
		}
	}

	// 割り込みもたどり着く入口になる
	const entries = [start, ...interrupts.map((n) => n.id)];
	const fromStart = new Set(entries.flatMap((id) => [...reachable(schema, id)]));
	for (const n of schema.nodes) {
		if (!fromStart.has(n.id)) warn(`「${n.id}」は start からも割り込みからもたどり着けません`, { node: n.id });
	}

	// --- 分岐の抜け。1 つの設問(選択・はい/いいえ)だけで分けている match は、全部の値を試せる
	const nodeIds = new Set(byId.keys());
	for (const n of schema.nodes) {
		const outs = outEdges(schema, n.id);
		if (n.type !== 'match' || !outs.length || outs.some((e) => e.isElse || !e.expr)) continue;
		const refs = outs.flatMap((e) => collectRefs(e.expr!));
		const q = byId.get(refs[0]?.name ?? '');
		if (!q || q.type !== 'question' || refs.some((r) => r.kind !== 'bare' || r.prop || r.name !== q.id)) continue;
		const values: Scalar[] | null =
			q.answer === 'select' ? (q.options ?? []).map((o) => o.value) : q.answer === 'boolean' ? [true, false] : null;
		// 任意の設問や、通らずにここへ来る経路のある設問は、未回答(null)のこともある
		const maybeEmpty = !q.required || entries.some((id) => reachable(schema, id, q.id).has(n.id));
		const missed = (values ? [...values, ...(maybeEmpty ? [null] : [])] : []).filter(
			(v) => !outs.some((e) => evaluate(e.expr!, { answers: { [q.id]: v }, params: {}, nodeIds }))
		);
		if (missed.length) {
			const names = missed.map((v) => (v === null ? '未回答' : v === true ? 'はい' : v === false ? 'いいえ' : String(v))).join('、');
			warn(
				`match「${n.id}」: 「${q.id}」が ${names} のとき、どの線にも当てはまらず、そこで終了します。else の線を足すか、条件を見直してください`,
				{ node: n.id }
			);
		}
	}

	// --- 値の種類。書き間違い(選択肢に無い値、数値と文字列の比較、文字列の計算など)は、
	// 実行すると黙って「当てはまらない」「—」「何もしない」になるので、ここで知らせる
	type T = 'number' | 'string' | 'boolean' | 'list' | 'unknown';
	type Kind = { t: T; sel?: boolean; /** 日付(YYYY-MM-DD の文字列) */ date?: boolean; name?: string; values?: Scalar[] };
	const PARAM_KIND = { text: 'string', number: 'number', boolean: 'boolean' } as const;
	const ANSWER_KIND = { text: 'string', date: 'string', number: 'number', boolean: 'boolean', select: 'string', multi_select: 'list' } as const;
	const KIND_JA: Record<T, string> = { number: '数値', string: '文字列', boolean: '「はい/いいえ」の値', list: '複数選択', unknown: '' };
	/** 値の並びから種類を決める(全部同じ種類のときだけ) */
	const kindOfValues = (vs: Scalar[]): T => {
		const ts = new Set(vs.map((v) => typeof v));
		return ts.size === 1 ? ([...ts][0] as T) : 'unknown';
	};
	const NUM_FNS = new Set(['round', 'floor', 'ceil', 'abs', 'min', 'max']);
	const kindOf = (e: Expr): Kind => {
		switch (e.k) {
			case 'lit':
				return { t: typeof e.value as T };
			case 'var':
				return { t: 'number', name: `$${e.name}` };
			case 'arith':
				return { t: 'number', name: '計算の結果' };
			case 'not':
			case 'logic':
			case 'cmp':
				return { t: 'boolean', name: '条件の結果' };
			case 'call':
				return e.fn === 'today' ? { t: 'string', date: true, name: 'today()' } : { t: 'number', name: `${e.fn}()` };
			case 'cond': {
				const a = kindOf(e.a).t;
				const b = kindOf(e.b).t;
				return { t: a === b ? a : 'unknown', name: '「? :」の結果' };
			}
		}
		if (e.k === 'param' || (e.k === 'ref' && !byId.has(e.name))) {
			const def = schema.params.find((x) => x.name === e.name);
			return def ? { t: PARAM_KIND[def.type], name: `::${e.name}` } : { t: 'unknown' };
		}
		const q = byId.get(e.name);
		if (q?.type !== 'question' || !q.answer) return { t: 'unknown' };
		if (e.prop) {
			// 選んだ選択肢の data。複数選択なら数値の合計になる
			const vs = (q.options ?? []).flatMap((o) => (o.data?.[e.prop!] !== undefined ? [o.data[e.prop!]] : []));
			const t = kindOfValues(vs);
			return { t: q.answer === 'multi_select' && t !== 'number' ? 'unknown' : t, name: `${e.name}.${e.prop}` };
		}
		const values = q.options?.map((o) => o.value);
		if (q.answer === 'select') return { t: kindOfValues(values ?? []), sel: true, name: e.name, values };
		return { t: ANSWER_KIND[q.answer], date: q.answer === 'date', name: e.name, values };
	};
	/** 日付の場所に書いた文字列が、YYYY-MM-DD の実在する日付でないか */
	const badDate = (e: Expr) => e.k === 'lit' && typeof e.value === 'string' && !isDate(e.value);
	const quote = (v: Scalar) => (typeof v === 'string' ? `"${v}"` : String(v));
	const show = (e: Expr, k: Kind) => (e.k === 'lit' ? quote(e.value) : `「${k.name ?? '式'}」`);
	/** 種類がわかっていて、want と違うか */
	const isNot = (k: Kind, want: T) => k.t !== 'unknown' && k.t !== want;
	/** 条件(はい/いいえ)の場所に、ほかの種類の値が来ていないか */
	const needBool = (e: Expr, where: string, at: Partial<Problem>) => {
		// 「? :」は、枝のどちらも条件になっていなければならない
		if (e.k === 'cond') return [e.a, e.b].forEach((x) => needBool(x, where, at));
		const k = kindOf(e);
		if (!isNot(k, 'boolean')) return;
		const how = k.t === 'number' ? '(例: `x > 0`)' : k.t === 'list' ? '(例: `x contains "値"`)' : '(例: `x == "値"`)';
		err(`${where}: ${show(e, k)}は${KIND_JA[k.t]}なので、そのままでは条件になりません。比べる式にしてください${how}`, at);
	};
	const needNum = (e: Expr, where: string, at: Partial<Problem>, what: string) => {
		if (e.k === 'cond') return [e.a, e.b].forEach((x) => needNum(x, where, at, what));
		const k = kindOf(e);
		if (!isNot(k, 'number')) return;
		const hint = k.t === 'string' ? '。文字をつなげることはできません(判定の文では {{ }} を分けて書きます)' : '';
		err(`${where}: ${show(e, k)}は${KIND_JA[k.t]}なので、${what}に使えません${hint}`, at);
	};
	/** 式全体を調べる。want は、その式が置かれた場所で求められる種類(線の条件なら boolean、加算なら number) */
	const checkTypes = (e: Expr, where: string, at: Partial<Problem>, want?: 'boolean' | 'number') => {
		if (want === 'boolean') needBool(e, where, at);
		if (want === 'number') needNum(e, where, at, '加算の量');
		switch (e.k) {
			case 'not':
				needBool(e.e, where, at);
				return checkTypes(e.e, where, at);
			case 'logic':
				needBool(e.l, where, at);
				needBool(e.r, where, at);
				checkTypes(e.l, where, at);
				return checkTypes(e.r, where, at);
			case 'cond':
				needBool(e.c, where, at);
				return [e.c, e.a, e.b].forEach((x) => checkTypes(x, where, at));
			case 'arith':
				needNum(e.l, where, at, '計算(+ - * /)');
				needNum(e.r, where, at, '計算(+ - * /)');
				if (e.op === '/' && e.r.k === 'lit' && e.r.value === 0) err(`${where}: 0 で割っています。結果が「なし」になります`, at);
				checkTypes(e.l, where, at);
				return checkTypes(e.r, where, at);
			case 'call':
				e.args.forEach((a) => checkTypes(a, where, at));
				if (NUM_FNS.has(e.fn)) e.args.forEach((a) => needNum(a, where, at, `${e.fn}() の引数`));
				if (e.fn === 'count') {
					const k = kindOf(e.args[0]);
					if (isNot(k, 'list')) err(`${where}: count() は複数選択の設問に使います(${show(e.args[0], k)}は${KIND_JA[k.t]})`, at);
				}
				if (e.fn === 'years_between') {
					for (const a of e.args) {
						const k = kindOf(a);
						if (isNot(k, 'string')) err(`${where}: years_between() には日付を渡します(${show(a, k)}は${KIND_JA[k.t]})`, at);
						else if (badDate(a)) err(`${where}: years_between() の日付 ${show(a, k)} は、実在する日付を "2026-01-31" の形(YYYY-MM-DD)で書きます`, at);
					}
				}
				return;
			case 'cmp':
				checkTypes(e.l, where, at);
				checkTypes(e.r, where, at);
				return checkCompare(e, where, at);
		}
	};
	const checkCompare = (e: Extract<Expr, { k: 'cmp' }>, where: string, at: Partial<Problem>) => {
		const l = kindOf(e.l);
		const r = kindOf(e.r);
		// 選択肢のある設問と値そのもの(リテラル)の比較は、選択肢に無い値も知らせる
		const [lit, other] = e.r.k === 'lit' ? [e.r, l] : e.l.k === 'lit' ? [e.l, r] : [null, null];
		if (lit && other?.name && (other.sel || other.t === 'list')) {
			const v = lit.value;
			if (other.t === 'list' && e.op !== 'contains') {
				return err(`${where}: 「${other.name}」は複数選択なので「${e.op}」では比べられません。contains を使ってください`, at);
			}
			if (other.sel && e.op === 'contains') {
				return err(`${where}: 「${other.name}」は 1 つだけ選ぶ設問なので contains は使えません。== を使ってください`, at);
			}
			if ((e.op === '==' || e.op === '!=' || e.op === 'contains') && !other.values?.includes(v as never)) {
				// 大小の比較(数値の選択肢に `level >= 2.5` など)は、選択肢に無い値でも意味がある
				return err(`${where}: 「${other.name}」の選択肢に ${quote(v)} はありません(選択肢: ${other.values?.join(' / ')})`, at);
			}
		}
		if (l.t === 'unknown' || r.t === 'unknown') return;
		// 日付は文字列として比べるので、形が違うと大小が狂う
		for (const [d, x, xk] of [[l, e.r, r], [r, e.l, l]] as const) {
			if (d.date && e.op !== 'contains' && badDate(x)) {
				return err(`${where}: 「${d.name}」は日付なので、${show(x, xk)} ではなく、実在する日付を "2026-01-31" の形(YYYY-MM-DD)で書いて比べます`, at);
			}
		}
		if (e.op === 'contains') {
			if (l.t === 'list') {
				if (r.t === 'list' || r.t === 'boolean') err(`${where}: contains の右には、選択肢の値を 1 つ書きます`, at);
			} else if (l.t !== 'string' || r.t !== 'string') {
				err(`${where}: contains は複数選択(または文字列)に使います。${show(e.l, l)}は${KIND_JA[l.t]}です`, at);
			}
			return;
		}
		if (l.t === 'list' || r.t === 'list') {
			const [x, k] = l.t === 'list' ? [e.l, l] : [e.r, r];
			return err(`${where}: ${show(x, k)}は複数選択なので「${e.op}」では比べられません。contains を使ってください`, at);
		}
		if (l.t !== r.t) {
			if (lit && other) return err(`${where}: ${show(other === l ? e.l : e.r, other)}は${KIND_JA[other.t]}なので、${quote(lit.value)} とは比べられません`, at);
			return err(`${where}: ${show(e.l, l)}は${KIND_JA[l.t]}、${show(e.r, r)}は${KIND_JA[r.t]}なので、比べても当てはまりません`, at);
		}
		if (l.t === 'boolean' && e.op !== '==' && e.op !== '!=') {
			err(`${where}: はい/いいえ は大小を比べられません。== か != を使ってください`, at);
		}
	};

	// --- 式の参照チェック。設問は、式を使うノード(from)の上流にあるものだけ読める
	const checkReads = (exprs: Expr[], from: string, where: string, at: Partial<Problem>) => {
		const upstream = ancestors(schema, from);
		for (const ref of exprs.flatMap((e) => collectRefs(e))) {
			const node = checkRef(ref, where, at);
			const prop = ref.kind === 'bare' ? ref.prop : undefined;
			if (!node) {
				if (prop) err(`${where}: 「${ref.name}.${prop}」の「.${prop}」は、選択肢のある設問にだけ書けます`, at);
				continue;
			}
			if (prop) {
				// 選んだ選択肢の data を読む。欠けている選択肢があると、そのとき計算が黙って止まる
				const missing = (node.options ?? []).filter((o) => o.data?.[prop] === undefined).map((o) => o.value);
				if (!node.options) {
					err(`${where}: 「${ref.name}.${prop}」の「${ref.name}」は選択肢のある設問(select / multi_select)ではありません`, at);
				} else if (missing.length) {
					err(`${where}: 「${ref.name}」の選択肢 ${missing.join('、')} に data の「${prop}」がありません`, at);
				} else if (node.answer === 'multi_select' && node.options.some((o) => typeof o.data?.[prop] !== 'number')) {
					// 複数選択は、選んだものの data を合計する
					err(`${where}: 「${ref.name}.${prop}」は複数選択の data なので、数値だけ読めます(選んだものの合計になります)`, at);
				}
			}
			if (node.type !== 'question') {
				err(`${where}: 「${ref.name}」は設問ではないので値を参照できません`, at);
			} else if (!upstream.has(ref.name)) {
				err(`${where}: 「${ref.name}」は「${from}」の上流にありません`, at);
			} else if (schema.strict && entries.some((id) => reachable(schema, id, ref.name).has(from))) {
				err(`${where}: 「${ref.name}」を通らずに「${from}」へ来る経路があります(strict モード)`, at);
			}
		}
	};
	for (const edge of schema.edges) {
		if (!edge.expr) continue;
		const where = `${edge.from} → ${edge.to}`;
		const at = { edge: edge.index, node: edge.from };
		checkReads([edge.expr], edge.from, where, at);
		checkTypes(edge.expr, where, at, 'boolean');
	}
	for (const n of schema.nodes) {
		const where = `${KIND_NAME[n.type]}「${n.id}」`;
		const exprs = n.type === 'interrupt' && n.expr ? [n.expr] : readExprs(n);
		// 割り込みの参照は上で調べてあるので、ここでは値の種類だけ
		if (n.type !== 'interrupt' && exprs.length) checkReads(exprs, n.id, where, { node: n.id });
		// 割り込みの when は条件、加算の by / set は数値。判定の文の {{ }} は何でも表示できる
		const want = n.type === 'interrupt' ? 'boolean' : n.type === 'count' ? 'number' : undefined;
		for (const e of exprs) checkTypes(e, where, { node: n.id }, want);
	}
}

const KIND_NAME: Partial<Record<NodeDef['type'], string>> = { count: '加算', result: '判定', interrupt: '割り込み' };

/** 加算の by と、判定の文中の {{ }} にある式(割り込みの when は別に調べる) */
function readExprs(n: NodeDef): Expr[] {
	if (n.type === 'count') return n.byExpr ? [n.byExpr] : [];
	if (n.type !== 'result') return [];
	return templateExprs(`${n.label ?? ''}\n${n.description ?? ''}`).flatMap((t) => (t.expr ? [t.expr] : []));
}

/** 式のどこかで today() を使っているか(使うなら、結果は回答した日によって変わる) */
export const usesToday = (schema: Schema): boolean =>
	[...schema.edges.flatMap((e) => (e.expr ? [e.expr] : [])), ...schema.nodes.flatMap((n) => (n.expr ? [n.expr] : readExprs(n)))].some((e) =>
		callsFn(e, 'today')
	);

export const hasErrors = (problems: Problem[]) => problems.some((p) => p.level === 'error');

/** 変数かパラメーターの指定 */
export interface NamedRef {
	kind: 'var' | 'param';
	name: string;
}

export interface RefUsers {
	/** 値を書き換えるノード(変数を増やす count) */
	writes: string[];
	/** 値を読むノード(match / interrupt の条件、加算の by の式、判定の文中の {{ }}) */
	reads: string[];
	/** 条件で値を読む match の枝(線の index) */
	edges: number[];
}

/** 変数・パラメーターを使っているノードと線。変数は散らばりやすいので、図とパネルから探せるようにする */
export function refUsers(schema: Schema, target: NamedRef): RefUsers {
	const nodeIds = new Set(schema.nodes.map((n) => n.id));
	const hits = (refs: ReturnType<typeof collectRefs>) =>
		refs.some((r) =>
			target.kind === 'var'
				? r.kind === 'var' && r.name === target.name
				: (r.kind === 'param' && r.name === target.name) ||
					(r.kind === 'bare' && r.name === target.name && !nodeIds.has(r.name))
		);
	const writes = target.kind === 'var' ? schema.nodes.filter((n) => n.type === 'count' && n.var === target.name) : [];
	const edges = schema.edges.filter((e) => e.expr && hits(collectRefs(e.expr)));
	const reads = new Set(edges.map((e) => e.from));
	for (const n of schema.nodes) {
		const exprs = n.type === 'interrupt' && n.expr ? [n.expr] : readExprs(n);
		if (exprs.some((e) => hits(collectRefs(e)))) reads.add(n.id);
	}
	// 並びは YAML のノード順にそろえる
	return {
		writes: writes.map((n) => n.id),
		reads: schema.nodes.filter((n) => reads.has(n.id)).map((n) => n.id),
		edges: edges.map((e) => e.index)
	};
}

/** ノードの時点で式から読める値 */
export interface ScopeAt {
	/** 上流の設問。maybe は、通らずにここへ来る経路がある(未回答のことがある)もの */
	questions: { node: NodeDef; maybe: boolean; props: string[] }[];
	params: ParamDef[];
	/** writers は、上流で値を書き換える加算ノード */
	vars: { def: VarDef; writers: string[] }[];
	/** 割り込みの条件では設問を読めない */
	noQuestions: boolean;
}

/** id のノードを評価する時点でスコープに入る設問・パラメーター・変数(id 自身の回答は含まない) */
export function scopeAt(schema: Schema, id: string): ScopeAt {
	const node = schema.nodes.find((n) => n.id === id);
	const noQuestions = node?.type === 'interrupt';
	const upstream = noQuestions ? new Set<string>() : ancestors(schema, id);
	const entries = schema.nodes.filter((n) => n.type === 'start' || n.type === 'interrupt').map((n) => n.id);
	const questions = schema.nodes
		.filter((n) => n.type === 'question' && upstream.has(n.id))
		.map((n) => ({
			node: n,
			maybe: entries.some((e) => e !== n.id && reachable(schema, e, n.id).has(id)),
			// 全部の選択肢にそろっている data だけが式で読める
			props: n.options?.length
				? Object.keys(n.options[0].data ?? {}).filter((k) => n.options!.every((o) => o.data?.[k] !== undefined))
				: []
		}));
	const vars = schema.vars.map((def) => ({
		def,
		writers: schema.nodes.filter((n) => n.type === 'count' && n.var === def.name && (noQuestions || upstream.has(n.id))).map((n) => n.id)
	}));
	return { questions, params: schema.params, vars, noQuestions };
}
