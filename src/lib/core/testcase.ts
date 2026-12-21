// テストケースYAML。スキーマYAMLとは別のファイルに書き、回答と期待する結果の組を並べる。
//
//   schema: car_insurance          # 省略可。書いたら、開いているスキーマの id と照らし合わせる
//   tests:
//     - name: 標準
//       params: { web_discount: true }   # 省略可。書かなかったパラメーターは既定値
//       today: 2027-01-01                 # 省略可。式の today() が返す日付を固定する
//       answers: { car_class: kei, ... }  # 設問の id: 回答
//       expect:                           # 書いた項目だけ確かめる
//         result: quote                   # たどり着く判定の id(判定なしで終わるなら null)
//         interrupted_by: special_case    # 割り込み(起きないなら null)
//         vars: { premium: 29771 }        # 変数の値(期待に書いた桁まで四捨五入して比べる)
//         asked: [age, plan]              # 聞かれる設問(この順で、これだけ)
//         not_asked: [grade]              # 聞かれない設問
//         text: 年額                       # 判定の文に含まれる文字

import { isMap, isSeq, parseDocument, type Document } from 'yaml';
import { breakdown, checkAnswer, outcomeText, walk, type WalkResult } from './play';
import { isDate, localToday, roundTo } from './expr';
import { unknownKeys, usesToday } from './schema';
import type { Schema, Value } from './types';

export interface Expect {
	result?: string | null;
	interrupted_by?: string | null;
	vars?: Record<string, number>;
	asked?: string[];
	not_asked?: string[];
	text?: string;
}

export interface TestCase {
	/** tests の何番目か */
	index: number;
	name: string;
	params: Record<string, Value>;
	answers: Record<string, Value>;
	expect: Expect;
	/** 式の today() が返す日付(YYYY-MM-DD)。省略時は実行した日 */
	today?: string;
	/** YAML の中でこのテストが書かれている範囲(文字位置) */
	range: { from: number; to: number } | null;
}

export interface TestFile {
	schemaId: string | null;
	tests: TestCase[];
	problems: string[];
}

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isValue = (v: unknown): v is Value =>
	v === null ||
	['string', 'number', 'boolean'].includes(typeof v) ||
	(Array.isArray(v) && v.every((x) => ['string', 'number', 'boolean'].includes(typeof x)));
const strList = (v: unknown) => (Array.isArray(v) ? v.map(String) : undefined);

export function parseTests(text: string): TestFile {
	const problems: string[] = [];
	const out: TestFile = { schemaId: null, tests: [], problems };
	const doc = parseDocument(text);
	if (doc.errors.length) {
		problems.push(`YAML構文エラー: ${doc.errors[0].message.split('\n')[0]}`);
		return out;
	}
	const raw = doc.toJS();
	if (raw == null) return out;
	if (!isRec(raw)) {
		problems.push('テストケースYAMLは「schema」と「tests」を持つマッピングにしてください');
		return out;
	}
	// 打ち間違えたキーは黙って無視され、何も確かめないまま「成功」になるので知らせる
	problems.push(...unknownKeys(raw, ['schema', 'tests'], 'テストケースYAML'));
	if (raw.schema != null) out.schemaId = String(raw.schema);
	if (raw.tests == null) return out;
	if (!Array.isArray(raw.tests)) {
		problems.push('tests はテストケースの配列にしてください');
		return out;
	}
	const items = doc.get('tests');
	raw.tests.forEach((t: unknown, i: number) => {
		const node = isSeq(items) ? items.items[i] : null;
		const r = (node as { range?: [number, number, number] } | null)?.range;
		const range = r ? { from: r[0], to: r[1] } : null;
		const name = isRec(t) && t.name != null ? String(t.name) : `テスト ${i + 1}`;
		if (!isRec(t)) {
			problems.push(`${i + 1} 番目のテストケースがマッピングになっていません`);
			return;
		}
		problems.push(...unknownKeys(t, ['name', 'params', 'today', 'answers', 'expect'], `「${name}」`));
		const answers: Record<string, Value> = {};
		const params: Record<string, Value> = {};
		for (const [key, target, what] of [
			['answers', answers, '回答'],
			['params', params, 'パラメーター']
		] as const) {
			const v = t[key];
			if (v == null) continue;
			if (!isRec(v)) {
				problems.push(`「${name}」の ${key} は「id: 値」のマッピングにしてください`);
				continue;
			}
			for (const [k, x] of Object.entries(v)) {
				if (isValue(x)) target[k] = x;
				else problems.push(`「${name}」の${what}「${k}」の値が読めません`);
			}
		}
		const e = isRec(t.expect) ? t.expect : {};
		if (t.expect != null && !isRec(t.expect)) problems.push(`「${name}」の expect はマッピングにしてください`);
		problems.push(...unknownKeys(e, ['result', 'interrupted_by', 'vars', 'asked', 'not_asked', 'text'], `「${name}」の expect`));
		for (const k of ['asked', 'not_asked'] as const) {
			if (e[k] != null && !Array.isArray(e[k])) problems.push(`「${name}」の expect.${k} は設問 id の配列にしてください(例: [age, plan])`);
		}
		if (e.vars != null && !isRec(e.vars)) problems.push(`「${name}」の expect.vars は「変数名: 値」のマッピングにしてください`);
		const expect: Expect = {};
		if ('result' in e) expect.result = e.result == null ? null : String(e.result);
		if ('interrupted_by' in e) expect.interrupted_by = e.interrupted_by == null ? null : String(e.interrupted_by);
		if (isRec(e.vars)) {
			expect.vars = {};
			for (const [k, x] of Object.entries(e.vars)) {
				if (typeof x === 'number') expect.vars[k] = x;
				else problems.push(`「${name}」の expect.vars の「${k}」は数値にしてください`);
			}
		}
		if (Array.isArray(e.asked)) expect.asked = strList(e.asked);
		if (Array.isArray(e.not_asked)) expect.not_asked = strList(e.not_asked);
		if (e.text != null) expect.text = String(e.text);
		const today = isDate(t.today) ? t.today : undefined;
		if (t.today != null && !today) problems.push(`「${name}」の today は、実在する日付を YYYY-MM-DD で書いてください`);
		out.tests.push({ index: i, name, params, answers, expect, today, range });
	});
	return out;
}

export interface Check {
	/** 何を確かめたか */
	label: string;
	expected: string;
	actual: string;
	ok: boolean;
}

export interface TestRun {
	ok: boolean;
	checks: Check[];
	/** 失敗ではないが知らせること(使われなかった回答など) */
	notes: string[];
	walk: WalkResult;
	params: Record<string, Value>;
}

const show = (v: unknown) =>
	v === null || v === undefined ? '(なし)' : Array.isArray(v) ? v.join(', ') || '(なし)' : String(v);
/** 小数点以下の桁数(2.35 なら 2) */
const decimals = (n: number) => Math.min(String(n).split('.')[1]?.length ?? 0, 15);
const round = (n: number, digits: number) => roundTo(n, digits).toLocaleString('ja-JP', { maximumFractionDigits: digits });

export function runTest(schema: Schema, t: TestCase): TestRun {
	const checks: Check[] = [];
	const notes: string[] = [];
	const fail = (label: string, expected: string, actual: string) => checks.push({ label, expected, actual, ok: false });
	const byId = new Map(schema.nodes.map((n) => [n.id, n]));

	// パラメーター: 既定値に、テストに書いた値を重ねる
	const params: Record<string, Value> = Object.fromEntries(schema.params.map((p) => [p.name, p.default]));
	for (const [k, v] of Object.entries(t.params)) {
		const def = schema.params.find((p) => p.name === k);
		if (!def) fail(`パラメーター ${k}`, 'スキーマにあるパラメーター', '定義されていません');
		else if (v !== null && typeof v !== (def.type === 'text' ? 'string' : def.type)) {
			fail(`パラメーター ${k}`, `${def.type} 型の値`, show(v));
		} else params[k] = v;
	}

	// 回答の値が設問の種類に合っているか
	for (const [id, v] of Object.entries(t.answers)) {
		const node = byId.get(id);
		if (!node || node.type !== 'question') {
			fail(`回答 ${id}`, 'スキーマにある設問', '設問がありません');
			continue;
		}
		const values = node.options?.map((o) => o.value);
		const bad =
			v === null
				? false
				: node.answer === 'number'
					? typeof v !== 'number'
					: node.answer === 'boolean'
						? typeof v !== 'boolean'
						: node.answer === 'select'
							? !values?.includes(v as never)
							: node.answer === 'multi_select'
								? !Array.isArray(v) || v.some((x) => !values?.includes(x as never))
								: typeof v !== 'string';
		if (bad) {
			const want = values ? `選択肢(${values.join(' / ')})` : `${node.answer} の値`;
			fail(`回答 ${id}`, want, show(v));
		}
	}

	const w = walk(schema, params, t.answers, Number.POSITIVE_INFINITY, t.today);

	// 聞かれた設問の回答が、回答画面でも通るか(必須なのに書かれていない、min / max / pattern に合わない)
	for (const id of w.answered) {
		const problem = checkAnswer(byId.get(id)!, t.answers[id] ?? null);
		// 種類の違いは上で知らせてある
		if (problem && !checks.some((c) => c.label === `回答 ${id}`)) fail(`回答 ${id}`, '回答画面で入力できる値', `${show(t.answers[id])}: ${problem}`);
	}
	for (const s of w.steps) {
		if (s.skipped) notes.push(`加算「${s.node}」の式が数値にならなかった(未回答の値を含むなど)ため、$${s.var} は変わっていません`);
	}
	if (w.stuckAt) notes.push(`分岐「${w.stuckAt}」でどの線にも当てはまらず、判定を出さずに終わりました`);
	const unused = Object.keys(t.answers).filter((id) => byId.has(id) && !w.answered.includes(id));
	if (unused.length) notes.push(`聞かれなかった設問の回答は使われていません: ${unused.join(', ')}`);

	const ex = t.expect;
	// 期待に書いた id の打ち間違い。存在しない設問は「聞かれない」が必ず成り立ってしまう
	for (const id of [...(ex.asked ?? []), ...(ex.not_asked ?? [])]) {
		if (byId.get(id)?.type !== 'question') fail(`期待の設問 ${id}`, 'スキーマにある設問', '設問がありません');
	}
	for (const [key, id, type] of [['result', ex.result, 'result'], ['interrupted_by', ex.interrupted_by, 'interrupt']] as const) {
		if (id != null && byId.get(id)?.type !== type) fail(`期待の ${key} ${id}`, `スキーマにある${type === 'result' ? '判定' : '割り込み'}`, 'ありません');
	}
	const check = (label: string, expected: string, actual: string, ok = expected === actual) =>
		checks.push({ label, expected, actual, ok });
	if ('result' in ex) check('判定', show(ex.result), show(w.outcome?.id ?? null));
	if ('interrupted_by' in ex) check('割り込み', show(ex.interrupted_by), show(w.interruptedBy));
	for (const [k, v] of Object.entries(ex.vars ?? {})) {
		const actual = w.vars[k];
		// 期待に書いた桁まで比べる。整数に丸めてしまうと、係数のような小さい値の違いを見逃す
		const d = decimals(v);
		if (actual === undefined) check(`変数 $${k}`, round(v, d), '(変数がありません)', false);
		else check(`変数 $${k}`, round(v, d), round(actual, d), roundTo(actual, d) === roundTo(v, d));
	}
	if (ex.asked) check('聞かれる設問', show(ex.asked), show(w.answered));
	if (ex.not_asked) {
		const hit = ex.not_asked.filter((id) => w.answered.includes(id));
		check('聞かれない設問', show(ex.not_asked), hit.length ? `${hit.join(', ')} が聞かれた` : '聞かれなかった', !hit.length);
	}
	if (ex.text !== undefined) {
		const text = w.outcome
			? `${outcomeText(schema, params, w, w.outcome.label, t.today)}\n${outcomeText(schema, params, w, w.outcome.description, t.today)}`
			: '';
		check('判定の文', `「${ex.text}」を含む`, text.includes(ex.text) ? '含む' : text.split('\n')[0] || '(判定なし)', text.includes(ex.text));
	}
	if (!Object.keys(ex).length) notes.push('expect が書かれていないため、最後まで進めるかだけを確かめました');
	return { ok: checks.every((c) => c.ok), checks, notes, walk: w, params };
}

/** 回答し終えた結果を、テストケースとしてテストケースYAMLの末尾に足す */
export function appendTest(
	text: string,
	schema: Schema,
	name: string,
	params: Record<string, Value>,
	w: WalkResult,
	today = localToday()
): string {
	const doc: Document = parseDocument(text.trim() ? text : `schema: ${schema.id}\ntests: []\n`);
	if (!isMap(doc.contents)) throw new Error('テストケースYAMLが読めないため、追加できません');
	if (!doc.has('schema')) doc.set('schema', schema.id);
	const tests = doc.get('tests');
	const expect: Record<string, unknown> = { result: w.outcome?.id ?? null };
	if (w.interruptedBy) expect.interrupted_by = w.interruptedBy;
	const vars = breakdown(schema, w).map((b) => [b.var, roundTo(w.vars[b.var])]);
	if (vars.length) expect.vars = Object.fromEntries(vars);
	expect.asked = w.answered;
	const item = doc.createNode({
		name,
		...(schema.params.length ? { params } : {}),
		// today() を使うスキーマでは、日が変わると結果も変わる。回答した日に固定しておく
		...(usesToday(schema) ? { today } : {}),
		answers: Object.fromEntries(w.answered.map((id) => [id, w.values[id]])),
		expect
	});
	// 回答と変数は1行に、聞かれる設問の一覧も1行に書いて、テストを縦に見やすくする
	for (const key of ['params', 'answers']) {
		const m = item.get(key, true);
		if (isMap(m)) m.flow = false;
	}
	const e = item.get('expect', true);
	if (isMap(e)) {
		const asked = e.get('asked', true);
		if (isSeq(asked)) asked.flow = true;
		const v = e.get('vars', true);
		if (isMap(v)) v.flow = true;
	}
	if (isSeq(tests)) {
		tests.flow = false;
		tests.items.push(item);
	} else doc.set('tests', doc.createNode([item]));
	return doc.toString({ lineWidth: 0 });
}
