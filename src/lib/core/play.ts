import { stringify } from 'yaml';
import { calc, collectRefs, evaluate, fillTemplate, isDate, roundTo, type Expr, type Scope } from './expr';
import { mergePoint } from './schema';
import type { EdgeDef, NodeDef, ParamDef, Scalar, Schema, Value } from './types';

/** 回答のしかた。form は一画面に並べる、step は1問ずつ「次へ」で進む */
export type AnswerMode = 'form' | 'step';

export interface WalkResult {
	/** 通ったノードid(start / match も含む)。出題中のノードが末尾 */
	visited: string[];
	/** 通った線の index */
	takenEdges: number[];
	/** 回答を確定した設問id(通った順) */
	answered: string[];
	/** 今回の経路で確定した回答 */
	values: Record<string, Value>;
	/** 出題中の設問。null なら終了 */
	current: NodeDef | null;
	/** 終了時にたどり着いた判定。判定以外で終わったときは null */
	outcome: NodeDef | null;
	/** どの線にも当てはまらず、そこで終わった分岐のid。最後まで進めたなら null */
	stuckAt: string | null;
	/** グラフの変数の現在値 */
	vars: Record<string, number>;
	/** 割り込みが起きたら、その割り込みノードのid */
	interruptedBy: string | null;
	/** 通った加算ノードと、そこで変数を増やした量(通った順)。判定結果の内訳に使う */
	steps: { node: string; var: string; delta: number; /** 式が数値にならず、何もしなかった */ skipped?: boolean }[];
	/** 一画面(walkForm)のときだけ使う。通った設問のうち、まだ答えが決まっていない(必須で空・入力チェックに通らない)もの */
	pending: string[];
	/**
	 * 一画面のときだけ使う。決まらない分岐があった場所。answered[index] の手前に、枝の設問が後から入る。
	 * end なら、そこで止まった(合流点が無いなどで、その先を出せなかった)
	 */
	gaps: FormGap[];
	/** 一画面のときだけ使う。決まらない設問を読む加算や、飛ばした枝の加算のせいで、値のわからない変数 */
	unknownVars: string[];
}

export interface FormGap {
	/** answered のこの位置の手前 */
	index: number;
	/** 決まらなかった分岐(または加算・割り込み)のノードid */
	node: string;
	/** 分岐が読む、まだ決まっていない設問 */
	reads: string[];
	end: boolean;
}

/** 式から `設問id.データ名` で読む、選択肢の data の表 */
export function optionData(schema: Schema): NonNullable<Scope['options']> {
	const out: NonNullable<Scope['options']> = {};
	for (const n of schema.nodes) {
		if (!n.options?.some((o) => o.data)) continue;
		out[n.id] = Object.fromEntries(n.options.map((o) => [String(o.value), o.data ?? {}]));
	}
	return out;
}

/**
 * start からたどり、step 問ぶんの回答を確定済みとして次に出題する設問を求める。
 * answers には経路外の古い回答が残っていてもよい(条件式からは見えない)。
 */
export function walk(
	schema: Schema,
	params: Record<string, Value>,
	answers: Record<string, Value>,
	step: number,
	/** today() の返す日付を固定する(テスト用) */
	today?: string
): WalkResult {
	return run(schema, params, answers, step, today);
}

/**
 * 一問ずつ答えるときの進み方。step 問目より手前に、答えの要る設問(必須で空・入力チェックに通らない)があれば、そこで止まる。
 * 一画面から切り替えたときや、回答の途中でスキーマを書き換えたときに、答えていない設問を飛ばして判定が出るのを防ぐ。
 */
export function walkStep(
	schema: Schema,
	params: Record<string, Value>,
	answers: Record<string, Value>,
	step: number,
	today?: string
): WalkResult {
	const w = walk(schema, params, answers, step, today);
	const byId = new Map(schema.nodes.map((n) => [n.id, n]));
	const bad = w.answered.findIndex((id) => checkAnswer(byId.get(id)!, normalizeAnswer(answers[id])) !== null);
	return bad < 0 ? w : walk(schema, params, answers, bad, today);
}

/**
 * 回答を始めた後にスキーマのパラメーターが変わっても使える値にそろえる。
 * 足された・名前や型の変わったパラメーターは既定値にする
 */
export function currentParams(schema: Schema, params: Record<string, Value>): Record<string, Value> {
	return Object.fromEntries(
		schema.params.map((p) => {
			const v = params[p.name];
			return [p.name, v === null || fitsParam(p, v) ? v : p.default];
		})
	);
}

/** 値がパラメーターの型に合うか */
export const fitsParam = (p: ParamDef, v: Value | undefined): boolean => typeof v === (p.type === 'text' ? 'string' : p.type);

/**
 * 一画面で答えるときの進み方。設問は答えが無くても通り抜ける。
 * 「まだ決まっていない設問」(必須なのに空・入力チェックに通らない)を読む分岐に来たら、
 * どの枝でも必ず通る合流点へ飛んで先へ進む。枝の中の設問は出さず、枝の中の設問と、枝の中の加算が書く変数は
 * 「わからない」ものとして扱う(それを読む分岐も決まらない)。
 * 合流点が無いとき、割り込みが起きるかわからないときは、そこで止まる。
 * 決まっていない設問が残るうちは判定を出さない。そのときの current は、決まっていない設問のうち最初のもの。
 */
export function walkForm(
	schema: Schema,
	params: Record<string, Value>,
	answers: Record<string, Value>,
	today?: string
): WalkResult {
	return run(schema, params, answers, 'form', today);
}

function run(
	schema: Schema,
	params: Record<string, Value>,
	answers: Record<string, Value>,
	step: number | 'form',
	today?: string
): WalkResult {
	const form = step === 'form';
	const byId = new Map(schema.nodes.map((n) => [n.id, n]));
	const nodeIds = new Set(byId.keys());
	const options = optionData(schema);
	const scope = (answers: Record<string, Value>): Scope => ({ answers, params, nodeIds, vars: res.vars, options, today });
	const res: WalkResult = {
		visited: [],
		takenEdges: [],
		answered: [],
		values: {},
		current: null,
		outcome: null,
		stuckAt: null,
		vars: Object.fromEntries(schema.vars.map((v) => [v.name, v.default])),
		interruptedBy: null,
		steps: [],
		pending: [],
		gaps: [],
		unknownVars: []
	};
	const interrupts = schema.nodes.filter((n) => n.type === 'interrupt' && n.expr);
	/** 飛ばした枝の中の設問と、値がわからなくなった変数(一画面のときだけ使う) */
	const unknownQ = new Set<string>();
	const unknownVar = new Set<string>();
	const unknownQuestion = (id: string) => res.pending.includes(id) || unknownQ.has(id);
	/** 式が、まだ決まっていない設問か、値のわからない変数を読むか */
	const undecided = (e: Expr | undefined) =>
		form &&
		!!e &&
		collectRefs(e).some((r) => (r.kind === 'bare' && unknownQuestion(r.name)) || (r.kind === 'var' && unknownVar.has(r.name)));
	/** 式が読む、まだ決まっていない設問 */
	const readsOf = (exprs: (Expr | undefined)[]) => [
		...new Set(
			exprs.flatMap((e) => (e ? collectRefs(e) : [])).flatMap((r) => (r.kind === 'bare' && unknownQuestion(r.name) ? [r.name] : []))
		)
	];
	/** 一画面で、これ以上先へ進めないところ。最初の決まっていない設問を current にする */
	const stop = (at?: string, exprs: (Expr | undefined)[] = []) => {
		if (at) res.gaps.push({ index: res.answered.length, node: at, reads: readsOf(exprs), end: true });
		res.current = byId.get(res.pending[0]) ?? null;
		res.unknownVars = schema.vars.map((v) => v.name).filter((v) => unknownVar.has(v));
		return res;
	};
	/** 開始直後と、変数が変わった後の割り込み。YAML の順に調べ、起きるかわからないものに当たったら 'unknown' */
	const interruptHit = (): NodeDef | 'unknown' | undefined => {
		for (const n of interrupts) {
			if (undecided(n.expr)) return 'unknown';
			if (evaluate(n.expr!, scope({}))) return n;
		}
	};

	/**
	 * 決まらない分岐の枝を飛ばして、合流点のノードを返す。飛ばせないなら null。
	 * 枝の中で割り込みが起きるかもしれない(割り込みの読む変数を枝の中で書く)ときも飛ばせない
	 */
	const skipBranch = (id: string): NodeDef | null => {
		const m = mergePoint(schema, id);
		const at = m && byId.get(m.at);
		if (!m || !at) return null;
		const arm = [...m.between].map((n) => byId.get(n)!).filter(Boolean);
		const written = new Set(arm.flatMap((n) => (n.type === 'count' && n.var ? [n.var] : [])));
		const mayInterrupt =
			!res.interruptedBy &&
			interrupts.some((n) => collectRefs(n.expr!).some((r) => r.kind === 'var' && written.has(r.name)));
		if (mayInterrupt) return null;
		for (const n of arm) if (n.type === 'question') unknownQ.add(n.id);
		for (const v of written) unknownVar.add(v);
		return at;
	};

	let node = schema.nodes.find((n) => n.type === 'start');
	// 検証済みのスキーマに閉路は無いが、念のため上限を置く(割り込みで1回跳ぶぶん余裕を持たせる)
	for (let guard = 0; node && guard <= schema.nodes.length * 2; guard++) {
		res.visited.push(node.id);
		if (node.type === 'start') {
			// パラメーターや変数のはじめの値だけで条件を満たす割り込みは、最初の設問より前に起きる
			const hit = interruptHit();
			if (hit && hit !== 'unknown') {
				res.interruptedBy = hit.id;
				node = hit;
				continue;
			}
		}
		if (node.type === 'result') {
			if (form && res.pending.length) return stop();
			res.outcome = node;
			return res;
		}
		if (node.type === 'question') {
			if (!form && res.answered.length >= step) {
				res.current = node;
				return res;
			}
			res.answered.push(node.id);
			res.values[node.id] = answers[node.id] ?? null;
			if (form && checkAnswer(node, normalizeAnswer(answers[node.id])) !== null) res.pending.push(node.id);
		}
		if (node.type === 'count' && node.var) {
			if (undecided(node.byExpr) || (unknownVar.has(node.var) && !node.assign)) {
				// 一画面: 足す量か、足される元の値が決まらない。変数の値がわからなくなるだけで、先へは進める
				unknownVar.add(node.var);
			} else {
				// 決まった値で置き換える(set)なら、わからなかった変数もまた決まる
				unknownVar.delete(node.var);
				const old = res.vars[node.var] ?? 0;
				const v = node.byExpr ? calc(node.byExpr, scope(res.values)) : (node.by ?? 1);
				// 数値にならなかった(未回答の値を含むなど)ときは、変数をそのままにする
				const ok = typeof v === 'number' && Number.isFinite(v);
				const next = !ok ? old : node.assign ? v : old + v;
				res.vars[node.var] = next;
				res.steps.push({ node: node.id, var: node.var, delta: next - old, ...(!ok && { skipped: true }) });
			}
			// 変数が変わったら割り込みを YAML の順に調べ、最初に条件を満たしたものへ即座に跳ぶ(1回だけ)
			if (!res.interruptedBy) {
				const hit = interruptHit();
				if (hit === 'unknown') return stop(node.id, [node.byExpr]);
				if (hit) {
					res.interruptedBy = hit.id;
					node = hit;
					continue;
				}
			}
		}
		const outs = schema.edges.filter((e) => e.from === node!.id);
		let edge: EdgeDef | undefined;
		if (node.type !== 'match') edge = outs[0];
		else {
			// 枝は上から順に調べる。決まっていない設問を読む枝まで来たら、どちらへ進むか決められない
			let blocked = false;
			for (const e of outs) {
				if (undecided(e.expr)) {
					blocked = true;
					break;
				}
				if (e.isElse || (e.expr && evaluate(e.expr, scope(res.values)))) {
					edge = e;
					break;
				}
			}
			if (blocked) {
				const next = skipBranch(node.id);
				if (!next) return stop(node.id, outs.map((e) => e.expr));
				res.gaps.push({ index: res.answered.length, node: node.id, reads: readsOf(outs.map((e) => e.expr)), end: false });
				node = next;
				continue;
			}
		}
		if (!edge) {
			if (node.type === 'match') res.stuckAt = node.id;
			break;
		}
		res.takenEdges.push(edge.index);
		node = byId.get(edge.to);
	}
	return form && res.pending.length ? stop() : res;
}

/** 判定の文(label / description)の {{ 式 }} を、たどり着いた時点の回答・変数で埋める */
export function outcomeText(
	schema: Schema,
	params: Record<string, Value>,
	result: WalkResult,
	text: string | undefined,
	today?: string
): string {
	if (!text) return '';
	const nodeIds = new Set(schema.nodes.map((n) => n.id));
	return fillTemplate(text, {
		answers: result.values,
		params,
		nodeIds,
		vars: result.vars,
		options: optionData(schema),
		today
	});
}

export interface Breakdown {
	var: string;
	label: string;
	rows: { node: string; label: string; delta: number }[];
	total: number;
}

/**
 * 判定結果に出す内訳。変数ごとに、増減のあった加算ノードを通った順に並べる(四捨五入して 0 になるものは省く)。
 * 0 から始まらない変数は、足して合計になるように、はじめの値を先頭に置く
 */
export function breakdown(schema: Schema, result: WalkResult): Breakdown[] {
	const byId = new Map(schema.nodes.map((n) => [n.id, n]));
	return schema.vars
		.map((v) => ({
			var: v.name,
			label: v.label ?? v.name,
			rows: result.steps
				.filter((s) => s.var === v.name && roundTo(s.delta) !== 0)
				.map((s) => ({ node: s.node, label: byId.get(s.node)?.label ?? s.node, delta: s.delta })),
			total: result.vars[v.name] ?? v.default
		}))
		.filter((b) => b.rows.length > 0)
		.map((b) => {
			const first = schema.vars.find((v) => v.name === b.var)!.default;
			return roundTo(first) === 0 ? b : { ...b, rows: [{ node: '', label: 'はじめの値', delta: first }, ...b.rows] };
		});
}

export interface Uncounted {
	node: string;
	label: string;
	/** 式が読む設問のうち、聞かれたのに未回答のもの(質問文)。空なら、ほかの理由(今回は聞かれていない・0 での割り算など) */
	unanswered: string[];
}

/** 式が数値にならず、何もしなかった加算。金額などに含まれていないことを知らせるのに使う */
export function uncounted(schema: Schema, result: WalkResult): Uncounted[] {
	const byId = new Map(schema.nodes.map((n) => [n.id, n]));
	return result.steps
		.filter((s) => s.skipped)
		.map((s) => {
			const node = byId.get(s.node);
			const reads = new Set((node?.byExpr ? collectRefs(node.byExpr) : []).flatMap((r) => (r.kind === 'bare' ? [r.name] : [])));
			return {
				node: s.node,
				label: node?.label ?? s.node,
				unanswered: [...reads].filter((id) => id in result.values && isEmpty(result.values[id])).map((id) => byId.get(id)?.label ?? id)
			};
		});
}

export function isEmpty(v: Value | undefined): boolean {
	return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

/** 入力値を回答として整える。空は null にする */
export function normalizeAnswer(v: Value | undefined): Value {
	if (typeof v === 'number' && !Number.isFinite(v)) return null;
	return isEmpty(v) ? null : (v as Value);
}

/** 問題なければ null、あればエラーメッセージ */
export function checkAnswer(node: NodeDef, v: Value): string | null {
	if (isEmpty(v)) return node.required ? 'この設問は必須です' : null;
	// 設問の種類に合わない値。回答の途中でスキーマを書き換えたときの古い回答や、テストケースの書き間違いで起きる
	const values = node.options?.map((o) => o.value) ?? [];
	const inOptions = (x: unknown) => values.includes(x as never);
	switch (node.answer) {
		case 'number':
			if (typeof v !== 'number') return '数値で入力してください';
			break;
		case 'boolean':
			if (typeof v !== 'boolean') return 'はい か いいえ を選んでください';
			break;
		case 'select':
			if (!inOptions(v)) return '選択肢から選んでください';
			break;
		case 'multi_select':
			if (!Array.isArray(v) || !v.every(inOptions)) return '選択肢から選んでください';
			break;
		case 'date':
			if (!isDate(v)) {
				return '実在する日付を YYYY-MM-DD の形で入力してください';
			}
			break;
		case 'text':
			if (typeof v !== 'string') return '文字で入力してください';
			break;
	}
	const date = node.answer === 'date';
	if (node.min !== undefined && typeof v === typeof node.min && (v as number | string) < node.min) {
		return date ? `${node.min} 以降の日付を入力してください` : `${node.min} 以上で入力してください`;
	}
	if (node.max !== undefined && typeof v === typeof node.max && (v as number | string) > node.max) {
		return date ? `${node.max} 以前の日付を入力してください` : `${node.max} 以下で入力してください`;
	}
	if (node.pattern && typeof v === 'string' && !new RegExp(`^(?:${node.pattern})$`).test(v)) {
		return '入力の形式が正しくありません';
	}
	return null;
}

/** URLクエリなどの文字列をパラメーターの型に合わせる。合わなければ undefined */
export function coerceParam(def: ParamDef, raw: string): Scalar | undefined {
	if (def.type === 'text') return raw;
	if (def.type === 'number') {
		const n = Number(raw);
		return raw.trim() !== '' && Number.isFinite(n) ? n : undefined;
	}
	if (raw === 'true' || raw === '1') return true;
	if (raw === 'false' || raw === '0') return false;
	return undefined;
}

/** デフォルト値を、URLクエリ(?name=value)で上書きした初期値 */
export function initialParams(schema: Schema, query: URLSearchParams): Record<string, Value> {
	const out: Record<string, Value> = {};
	for (const def of schema.params) {
		const q = query.get(def.name);
		out[def.name] = (q !== null ? coerceParam(def, q) : undefined) ?? def.default;
	}
	return out;
}

export function buildAnswerYaml(
	schema: Schema,
	params: Record<string, Value>,
	result: WalkResult,
	answeredAt: Date
): string {
	const out: Record<string, unknown> = {
		_meta: {
			schema: schema.id,
			version: schema.version,
			params: Object.fromEntries(schema.params.map((p) => [p.name, params[p.name] ?? null])),
			// 一画面で値がまだわからない変数は null にする
			...(schema.vars.length
				? { vars: Object.fromEntries(Object.entries(result.vars).map(([k, v]) => [k, result.unknownVars.includes(k) ? null : v])) }
				: {}),
			...(result.outcome ? { result: result.outcome.id } : {}),
			...(result.interruptedBy ? { interrupted_by: result.interruptedBy } : {}),
			answered_at: answeredAt.toISOString()
		}
	};
	for (const id of result.answered) out[id] = result.values[id];
	return stringify(out);
}
