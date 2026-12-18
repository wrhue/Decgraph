import { stringify } from 'yaml';
import { calc, collectRefs, evaluate, fillTemplate, type Expr, type Scope } from './expr';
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
	/** グラフの変数の現在値 */
	vars: Record<string, number>;
	/** 割り込みが起きたら、その割り込みノードのid */
	interruptedBy: string | null;
	/** 通った加算ノードと、そこで変数を増やした量(通った順)。判定結果の内訳に使う */
	steps: { node: string; var: string; delta: number; /** 式が数値にならず、何もしなかった */ skipped?: boolean }[];
	/** 一画面(walkForm)のときだけ使う。通った設問のうち、まだ答えが決まっていない(必須で空・入力チェックに通らない)もの */
	pending: string[];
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
 * 一画面で答えるときの進み方。設問は答えが無くても通り抜け、
 * 「まだ決まっていない設問」(必須なのに空・入力チェックに通らない)を読む分岐や加算に来たところで止まる。
 * 分岐が決まらない限り、その先の設問は出さない。決まっていない設問が残るうちは判定も出さない。
 * 止まったときの current は、決まっていない設問のうち最初のもの。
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
		vars: Object.fromEntries(schema.vars.map((v) => [v.name, v.default])),
		interruptedBy: null,
		steps: [],
		pending: []
	};
	const interrupts = schema.nodes.filter((n) => n.type === 'interrupt' && n.expr);
	/** 式が、まだ決まっていない設問を読むか */
	const undecided = (e: Expr | undefined) =>
		!!e && res.pending.length > 0 && collectRefs(e).some((r) => r.kind === 'bare' && res.pending.includes(r.name));
	/** 一画面で、これ以上先へ進めないところ。最初の決まっていない設問を current にする */
	const stop = () => {
		res.current = byId.get(res.pending[0]) ?? null;
		return res;
	};

	let node = schema.nodes.find((n) => n.type === 'start');
	// 検証済みのスキーマに閉路は無いが、念のため上限を置く(割り込みで1回跳ぶぶん余裕を持たせる)
	for (let guard = 0; node && guard <= schema.nodes.length * 2; guard++) {
		res.visited.push(node.id);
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
			if (form && undecided(node.byExpr)) return stop();
			const old = res.vars[node.var] ?? 0;
			const v = node.byExpr ? calc(node.byExpr, scope(res.values)) : (node.by ?? 1);
			// 数値にならなかった(未回答の値を含むなど)ときは、変数をそのままにする
			const ok = typeof v === 'number' && Number.isFinite(v);
			const next = !ok ? old : node.assign ? v : old + v;
			res.vars[node.var] = next;
			res.steps.push({ node: node.id, var: node.var, delta: next - old, ...(!ok && { skipped: true }) });
			// 変数が変わったら割り込みを YAML の順に調べ、最初に条件を満たしたものへ即座に跳ぶ(1回だけ)
			if (!res.interruptedBy) {
				const hit = interrupts.find((n) => evaluate(n.expr!, scope({})));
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
			for (const e of outs) {
				if (form && undecided(e.expr)) return stop();
				if (e.isElse || (e.expr && evaluate(e.expr, scope(res.values)))) {
					edge = e;
					break;
				}
			}
		}
		if (!edge) break;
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

/** 判定結果に出す内訳。変数ごとに、増減のあった加算ノードを通った順に並べる(四捨五入して 0 になるものは省く) */
export function breakdown(schema: Schema, result: WalkResult): Breakdown[] {
	const byId = new Map(schema.nodes.map((n) => [n.id, n]));
	return schema.vars
		.map((v) => ({
			var: v.name,
			label: v.label ?? v.name,
			rows: result.steps
				.filter((s) => s.var === v.name && Math.round(s.delta) !== 0)
				.map((s) => ({ node: s.node, label: byId.get(s.node)?.label ?? s.node, delta: s.delta })),
			total: result.vars[v.name] ?? v.default
		}))
		.filter((b) => b.rows.length > 0);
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
			...(schema.vars.length ? { vars: result.vars } : {}),
			...(result.outcome ? { result: result.outcome.id } : {}),
			...(result.interruptedBy ? { interrupted_by: result.interruptedBy } : {}),
			answered_at: answeredAt.toISOString()
		}
	};
	for (const id of result.answered) out[id] = result.values[id];
	return stringify(out);
}
