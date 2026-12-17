import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { evaluate, ExprError, parseExpr, rewriteRefs, type Scope } from './expr';
import { layout } from './layout';
import { buildAnswerYaml, checkAnswer, initialParams, walk } from './play';
import { hasErrors, paramUsage, parseSchema } from './schema';
import type { Value } from './types';
import {
	addParam,
	removeParam,
	renameGraph,
	setEdgeWhen,
	setGraphField,
	setNodePos,
	updateParam
} from './yaml-edit';

const sample = readFileSync(new URL('../sample.yaml', import.meta.url), 'utf8');

const scope = (answers: Record<string, Value>, params: Record<string, Value> = {}): Scope => ({
	answers,
	params,
	nodeIds: new Set(['age', 'name', 'hobbies', 'member'])
});
const ev = (src: string, answers: Record<string, Value> = {}, params: Record<string, Value> = {}) =>
	evaluate(parseExpr(src), scope(answers, params));

describe('条件式', () => {
	it('比較と論理演算', () => {
		expect(ev('age > 3', { age: 34 })).toBe(true);
		expect(ev('age > 3', { age: 3 })).toBe(false);
		expect(ev('age >= 3 && name == "taro"', { age: 3, name: 'taro' })).toBe(true);
		expect(ev("age < 0 || name != 'jiro'", { age: 3, name: 'taro' })).toBe(true);
		expect(ev('!(age > 3) && age > -1.5', { age: 1 })).toBe(true);
	});

	it('&& は || より強く結合する', () => {
		expect(ev('age == 1 || age == 2 && name == "x"', { age: 1, name: 'y' })).toBe(true);
		expect(ev('(age == 1 || age == 2) && name == "x"', { age: 1, name: 'y' })).toBe(false);
	});

	it('contains と boolean', () => {
		expect(ev('hobbies contains "music"', { hobbies: ['music', 'games'] })).toBe(true);
		expect(ev('hobbies contains "sports"', { hobbies: ['music'] })).toBe(false);
		expect(ev('member', { member: true })).toBe(true);
		expect(ev('!member', { member: false })).toBe(true);
		expect(ev('name', { name: 'taro' })).toBe(false);
	});

	it('未回答(null)を含む比較は != も含めて偽', () => {
		expect(ev('age > 3')).toBe(false);
		expect(ev('age != 3')).toBe(false);
		expect(ev('age == 3')).toBe(false);
		expect(ev('!(age == 3)')).toBe(true);
		expect(ev('hobbies contains "music"')).toBe(false);
	});

	it('型が違う比較は偽', () => {
		expect(ev('age == "3"', { age: 3 })).toBe(false);
		expect(ev('age > "2"', { age: 3 })).toBe(false);
	});

	it('パラメーター参照', () => {
		expect(ev('::region == "JP"', {}, { region: 'JP' })).toBe(true);
		expect(ev('sample::region == "JP"', {}, { region: 'JP' })).toBe(true);
		expect(ev('region == "JP"', {}, { region: 'JP' })).toBe(true);
	});

	it('構文エラー', () => {
		for (const src of ['age >', 'age = 3', 'age > 3 and x', '(age > 3', 'age > 3 )', '"abc', 'a + 1', '']) {
			expect(() => parseExpr(src), src).toThrow(ExprError);
		}
	});
});

const errors = (text: string) =>
	parseSchema(text)
		.problems.filter((p) => p.level === 'error')
		.map((p) => p.message);
const warnings = (text: string) =>
	parseSchema(text)
		.problems.filter((p) => p.level === 'warning')
		.map((p) => p.message);

const base = (extraNodes: string, edges: string, head = '') => `
id: t
version: 1.0
${head}
nodes:
  - { id: start, type: start }
  - { id: age, type: question, answer: number }
  - { id: gate, type: match }
  - { id: a, type: question, answer: text }
${extraNodes}
edges:
  - { from: start, to: age }
  - { from: age, to: gate }
${edges}
`;
const B = '  - { id: b, type: question, answer: text }';

describe('スキーマ検証', () => {
	it('サンプルは問題なし', () => {
		expect(parseSchema(sample).problems).toEqual([]);
	});

	it('version は書いた通りの文字列で読む', () => {
		expect(parseSchema(sample.replace('version: 1.2.0', 'version: 1.20')).schema?.version).toBe('1.20');
		expect(parseSchema(sample.replace('version: 1.2.0', 'version: sn2023.398')).schema?.version).toBe(
			'sn2023.398'
		);
		expect(errors(sample.replace('version: 1.2.0', 'version: 1.2-beta'))[0]).toContain('version');
	});

	it('YAML構文エラー', () => {
		const r = parseSchema('id: [1\nversion: 2');
		expect(r.schema).toBeNull();
		expect(hasErrors(r.problems)).toBe(true);
	});

	it('uid の形式と重複', () => {
		expect(errors(sample.replace('id: age\n', 'id: Age\n'))[0]).toContain('Age');
		expect(errors(sample.replace('id: guardian', 'id: age')).join()).toContain('重複');
	});

	it('start は1つだけ', () => {
		expect(errors(sample.replace('type: start', 'type: match')).join()).toContain('start ノードが1つ必要');
		expect(errors(base('  - { id: s2, type: start }', '')).join()).toContain('1つだけ');
	});

	it('match 以外からは1本しか出せない', () => {
		const e = errors(base('', '  - { from: start, to: a }'));
		expect(e.join()).toContain('分岐できるのは match だけ');
	});

	it('when は match の線にだけ必要', () => {
		expect(errors(base('', '  - { from: gate, to: a }')).join()).toContain('when が必要');
		expect(errors(base(B, "  - { from: gate, to: a, when: else }\n  - { from: a, to: b, when: 'age > 1' }")).join()).toContain(
			'match から出る線だけ'
		);
	});

	it('閉路はエラー', () => {
		const e = errors(base('', '  - { from: gate, to: a, when: else }\n  - { from: a, to: age }'));
		expect(e.join()).toContain('閉路');
	});

	it('下流や別の枝のノードは参照できない', () => {
		const e = errors(base(B, "  - { from: gate, to: a, when: 'b == \"x\"' }\n  - { from: a, to: b }"));
		expect(e.join()).toContain('上流にありません');
	});

	it('未定義の名前と構文エラー', () => {
		expect(errors(base('', "  - { from: gate, to: a, when: 'nope > 1' }")).join()).toContain('nope');
		expect(errors(base('', "  - { from: gate, to: a, when: 'age >' }")).join()).toContain('読めません');
	});

	it('パラメーター: 接頭辞なしは warning、グラフ名違いと未定義は error', () => {
		const head = 'params:\n  region: { type: text, default: JP }';
		const edge = (w: string) => `  - { from: gate, to: a, when: '${w}' }`;
		expect(parseSchema(base('', edge('::region == "JP"'), head)).problems).toEqual([]);
		expect(parseSchema(base('', edge('t::region == "JP"'), head)).problems).toEqual([]);
		expect(errors(base('', edge('region == "JP"'), head))).toEqual([]);
		expect(warnings(base('', edge('region == "JP"'), head)).join()).toContain('::region');
		expect(errors(base('', edge('other::region == "JP"'), head)).join()).toContain('グラフ名');
		expect(errors(base('', edge('::nope == "JP"'), head)).join()).toContain('定義されていません');
	});

	// start → age → gate ─(age>3)→ a ─┐
	//                   └─(else)──────┴→ g2 ─(a == "x")→ b
	const merge = (strict: boolean) =>
		base(
			B + '\n  - { id: g2, type: match }',
			`  - { from: gate, to: a, when: 'age > 3' }
  - { from: gate, to: g2, when: else }
  - { from: a, to: g2 }
  - { from: g2, to: b, when: 'a == "x" || age > 100' }`,
			`strict: ${strict}`
		);

	it('strict: 必ず通るとは限らないノードの参照はエラー', () => {
		expect(parseSchema(merge(false)).problems).toEqual([]);
		const e = errors(merge(true));
		expect(e).toHaveLength(1);
		expect(e[0]).toContain('「a」を通らずに');
	});

	it('else の後ろの枝と到達できないノードは warning', () => {
		const w = warnings(
			base(B + '\n  - { id: orphan, type: question, answer: text }', "  - { from: gate, to: a, when: else }\n  - { from: gate, to: b, when: 'age > 1' }")
		);
		expect(w.join()).toContain('else より後');
		expect(w.join()).toContain('orphan');
	});
});

describe('再生', () => {
	const { schema } = parseSchema(sample);
	const s = schema!;
	const params = { region: 'JP' };

	it('最初の設問から始まる', () => {
		const r = walk(s, params, {}, 0);
		expect(r.current?.id).toBe('age');
		expect(r.visited).toEqual(['start', 'age']);
	});

	it('age > 3 の経路', () => {
		const answers = { age: 34, hobbies: ['music'], instrument: true, plan: 'pro', start_date: '2027-01-01' };
		expect(walk(s, params, answers, 1).current?.id).toBe('hobbies');
		expect(walk(s, params, answers, 2).current?.id).toBe('instrument');
		expect(walk(s, params, answers, 4).current?.id).toBe('start_date');
		const end = walk(s, params, { ...answers, comment: null }, 6);
		expect(end.current).toBeNull();
		expect(end.answered).toEqual(['age', 'hobbies', 'instrument', 'plan', 'start_date', 'comment']);
	});

	it('else の経路と、パラメーターによる分岐', () => {
		const answers = { age: 2, guardian: 'hanako', plan: 'pro' };
		expect(walk(s, params, answers, 1).current?.id).toBe('guardian');
		expect(walk(s, params, answers, 3).current?.id).toBe('start_date');
		expect(walk(s, { region: 'US' }, answers, 3).current?.id).toBe('comment');
	});

	it('通らなかった経路の古い回答は条件にも結果にも出ない', () => {
		// 以前 age: 34 で hobbies に music と答えた後、戻って age を 2 に変えた
		const answers = { age: 2, hobbies: ['music'], instrument: true, guardian: 'hanako', plan: 'free', comment: 'ok' };
		const end = walk(s, params, answers, 10);
		expect(end.current).toBeNull();
		expect(end.answered).toEqual(['age', 'guardian', 'plan', 'comment']);
		expect(Object.keys(end.values)).toEqual(['age', 'guardian', 'plan', 'comment']);
	});

	it('else が無くどれにも当たらなければ終了', () => {
		const r = parseSchema(base('', "  - { from: gate, to: a, when: 'age > 3' }"));
		expect(r.problems).toEqual([]);
		expect(walk(r.schema!, {}, { age: 1 }, 1).current).toBeNull();
		expect(walk(r.schema!, {}, { age: 5 }, 1).current?.id).toBe('a');
	});

	it('必須チェック', () => {
		const age = s.nodes.find((n) => n.id === 'age')!;
		const comment = s.nodes.find((n) => n.id === 'comment')!;
		expect(checkAnswer(age, null)).not.toBeNull();
		expect(checkAnswer(age, 0)).toBeNull();
		expect(checkAnswer(comment, null)).toBeNull();
	});

	it('パラメーターの初期値はURLクエリで上書きできる', () => {
		expect(initialParams(s, new URLSearchParams(''))).toEqual({ region: 'JP' });
		expect(initialParams(s, new URLSearchParams('region=US'))).toEqual({ region: 'US' });
	});

	it('回答YAMLは _meta + フラットな回答', () => {
		const end = walk(s, params, { age: 2, guardian: 'hanako', plan: 'free', comment: null }, 10);
		const out = parse(buildAnswerYaml(s, params, end, new Date('2026-12-18T00:00:00Z')));
		expect(out).toEqual({
			_meta: {
				schema: 'sample',
				version: '1.2.0',
				params: { region: 'JP' },
				answered_at: '2026-12-18T00:00:00.000Z'
			},
			age: 2,
			guardian: 'hanako',
			plan: 'free',
			comment: null
		});
	});
});

describe('レイアウトとYAML書き戻し', () => {
	it('pos が無ければ上から下へ自動配置する', () => {
		const pos = layout(parseSchema(sample).schema!);
		expect(pos.start.y).toBeLessThan(pos.age.y);
		expect(pos.age.y).toBeLessThan(pos.age_gate.y);
		expect(pos.hobbies.x).not.toBe(pos.guardian.x);
	});

	it('pos の書き戻しはコメントを保ち、読み直すと反映される', () => {
		const text = setNodePos(sample, 'age', [120, 80]);
		expect(text).toContain('# Decgraph サンプルスキーマ');
		const r = parseSchema(text);
		expect(r.problems).toEqual([]);
		expect(r.schema!.nodes.find((n) => n.id === 'age')!.pos).toEqual([120, 80]);
		expect(layout(r.schema!).age).toEqual({ x: 120, y: 80 });
	});

	it('when の書き戻し', () => {
		const text = setEdgeWhen(sample, 2, '!(age < 10) && ::region == "JP"');
		const r = parseSchema(text);
		expect(r.problems).toEqual([]);
		expect(r.schema!.edges[2].when).toBe('!(age < 10) && ::region == "JP"');
	});
});

describe('パラメーターとグラフ設定のGUI編集', () => {
	const read = (text: string) => {
		const r = parseSchema(text);
		expect(r.problems).toEqual([]);
		return r.schema!;
	};

	it('参照の書き換えは文字列リテラルの中を触らない', () => {
		const src = `region == "region" && ::region != 'x::region' || sample::region == "JP" && regional`;
		const out = rewriteRefs(src, (r) => (r.name === 'region' ? `${r.kind === 'param' ? `${r.graph ?? ''}::` : ''}area` : null));
		expect(out).toBe(`area == "region" && ::area != 'x::region' || sample::area == "JP" && regional`);
	});

	it('パラメーターを追加・削除する', () => {
		let text = addParam(sample, { name: 'is_member', type: 'boolean', default: false, label: '会員' });
		let s = read(text);
		expect(s.params.map((p) => p.name)).toEqual(['region', 'is_member']);
		expect(s.params[1]).toEqual({ name: 'is_member', type: 'boolean', default: false, label: '会員' });
		// 同じ名前は追加しない
		expect(addParam(text, { name: 'region', type: 'text', default: null })).toBe(text);
		text = removeParam(text, 'is_member');
		expect(read(text).params.map((p) => p.name)).toEqual(['region']);
	});

	it('params が無いスキーマでは nodes の前に作り、空になったら消す', () => {
		const noParams = sample.replace(/params:\n(?: {2}.*\n)+\n/, '').replace(' && ::region == "JP"', '');
		expect(noParams).not.toContain('params:');
		const text = addParam(noParams, { name: 'limit', type: 'number', default: 3 });
		expect(text.indexOf('params:')).toBeLessThan(text.indexOf('nodes:'));
		expect(read(text).params[0]).toMatchObject({ name: 'limit', type: 'number', default: 3 });
		expect(removeParam(text, 'limit')).not.toContain('params');
	});

	it('名前を変えると条件式の参照も追従し、コメントは残る', () => {
		const text = updateParam(sample, 'region', { name: 'area', type: 'text', default: 'US', label: '地域' });
		expect(text).toContain('# Decgraph サンプルスキーマ');
		const s = read(text);
		expect(s.params).toEqual([{ name: 'area', type: 'text', default: 'US', label: '地域' }]);
		expect(s.edges[10].when).toBe('plan == "pro" && ::area == "JP"');
		expect(paramUsage(s, 'area')).toBe(1);
	});

	it('型と既定値を変える。既定値 null と空の表示名は項目ごと消す', () => {
		const text = updateParam(sample, 'region', { name: 'region', type: 'number', default: null, label: '' });
		expect(text).not.toMatch(/default: JP|label: 地域/);
		expect(parseSchema(text).schema!.params[0]).toMatchObject({ type: 'number', default: null });
	});

	it('既存の名前への変更はしない', () => {
		const text = addParam(sample, { name: 'lang', type: 'text', default: 'ja' });
		expect(updateParam(text, 'lang', { name: 'region', type: 'text', default: 'ja' })).toBe(text);
	});

	it('グラフ設定: version は文字列のまま、id の変更は 旧id:: の参照も追従', () => {
		let text = setGraphField(sample, 'version', '1.20');
		expect(read(text).version).toBe('1.20');
		text = setGraphField(text, 'strict', true);
		expect(read(text).strict).toBe(true);
		text = setGraphField(text, 'title', null);
		expect(read(text).title).toBeUndefined();
		text = setEdgeWhen(text, 10, 'sample::region == "JP"');
		text = renameGraph(text, 'survey');
		const s = read(text);
		expect(s.id).toBe('survey');
		expect(s.edges[10].when).toBe('survey::region == "JP"');
	});
});
