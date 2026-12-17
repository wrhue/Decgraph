import { stringify } from 'yaml';
import { calc, evaluate, fillTemplate } from './expr';
import type { NodeDef, ParamDef, Scalar, Schema, Value } from './types';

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
}

/**
 * start からたどり、step 問ぶんの回答を確定済みとして次に出題する設問を求める。
 * answers には経路外の古い回答が残っていてもよい(条件式からは見えない)。
 */
export function walk(
	schema: Schema,
	params: Record<string, Value>,
	answers: Record<string, Value>,
	step: number
): WalkResult {
	const byId = new Map(schema.nodes.map((n) => [n.id, n]));
	const nodeIds = new Set(byId.keys());
	const res: WalkResult = {
		visited: [],
		takenEdges: [],
		answered: [],
		values: {},
		current: null,
		outcome: null,
		vars: Object.fromEntries(schema.vars.map((v) => [v.name, v.default])),
		interruptedBy: null
	};
	const interrupts = schema.nodes.filter((n) => n.type === 'interrupt' && n.expr);

	let node = schema.nodes.find((n) => n.type === 'start');
	// 検証済みのスキーマに閉路は無いが、念のため上限を置く(割り込みで1回跳ぶぶん余裕を持たせる)
	for (let guard = 0; node && guard <= schema.nodes.length * 2; guard++) {
		res.visited.push(node.id);
		if (node.type === 'result') {
			res.outcome = node;
			return res;
		}
		if (node.type === 'question') {
			if (res.answered.length >= step) {
				res.current = node;
				return res;
			}
			res.answered.push(node.id);
			res.values[node.id] = answers[node.id] ?? null;
		}
		if (node.type === 'count' && node.var) {
			const by = node.byExpr
				? calc(node.byExpr, { answers: res.values, params, nodeIds, vars: res.vars })
				: (node.by ?? 1);
			res.vars[node.var] = (res.vars[node.var] ?? 0) + (typeof by === 'number' ? by : 0);
			// 変数が変わったら割り込みを YAML の順に調べ、最初に条件を満たしたものへ即座に跳ぶ(1回だけ)
			if (!res.interruptedBy) {
				const hit = interrupts.find((n) =>
					evaluate(n.expr!, { answers: {}, params, nodeIds, vars: res.vars })
				);
				if (hit) {
					res.interruptedBy = hit.id;
					node = hit;
					continue;
				}
			}
		}
		const outs = schema.edges.filter((e) => e.from === node!.id);
		const edge =
			node.type === 'match'
				? outs.find(
						(e) =>
							e.isElse ||
							(e.expr && evaluate(e.expr, { answers: res.values, params, nodeIds, vars: res.vars }))
					)
				: outs[0];
		if (!edge) break;
		res.takenEdges.push(edge.index);
		node = byId.get(edge.to);
	}
	return res;
}

/** 判定の文(label / description)の {{ 式 }} を、たどり着いた時点の回答・変数で埋める */
export function outcomeText(
	schema: Schema,
	params: Record<string, Value>,
	result: WalkResult,
	text: string | undefined
): string {
	if (!text) return '';
	const nodeIds = new Set(schema.nodes.map((n) => n.id));
	return fillTemplate(text, { answers: result.values, params, nodeIds, vars: result.vars });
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
	return node.required && isEmpty(v) ? 'この設問は必須です' : null;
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
