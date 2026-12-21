import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { calc, evaluate, ExprError, fillTemplate, isDate, roundTo, parseExpr, rewriteRefs, type Scope } from './expr';
import { layout } from './layout';
import { breakdown, buildAnswerYaml, checkAnswer, currentParams, initialParams, outcomeText, walk, uncounted, walkForm, walkStep } from './play';
import { hasErrors, mergePoint, parseSchema, refUsers, scopeAt } from './schema';
import type { Value } from './types';
import { TEMPLATES } from '../templates/index';
import { appendTest, parseTests, runTest } from './testcase';
import {
	renameInTests,
	addParam,
	removeParam,
	renameGraph,
	setEdgeWhen,
	setGraphField,
	setNodePos,
	updateParam,
	locateNode,
	renameNode,
	setNodeField,
	setNodeOptions
} from './yaml-edit';

const sample = readFileSync(new URL('../templates/survey.yaml', import.meta.url), 'utf8');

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
		// 否定しても、決まらないものは決まらない
		expect(ev('!(age == 3)')).toBe(false);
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
		for (const src of ['age >', 'age = 3', 'age > 3 and x', '(age > 3', 'age > 3 )', '"abc', 'a +', 'a ? 1', '']) {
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
		expect(refUsers(s, { kind: 'param', name: 'area' }).edges).toHaveLength(1);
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

describe('判定・合流ノードとライセンス判定テンプレート', () => {
	const licenseText = readFileSync(new URL('../templates/license.yaml', import.meta.url), 'utf8');
	const s = parseSchema(licenseText).schema!;
	const JP = { region: 'JP', campaign: false, seat_threshold: 250 };
	const judge = (answers: Record<string, Value>, params: Record<string, Value> = JP) => {
		const r = walk(s, params, answers, 100);
		expect(r.current).toBeNull();
		return r.outcome?.id;
	};

	it('問題なく読める。判定は6種類で、どの判定にも線は1本だけ入る(合流で束ねる)', () => {
		expect(parseSchema(licenseText).problems).toEqual([]);
		expect(s.version).toBe('2026.12');
		const results = s.nodes.filter((n) => n.type === 'result');
		expect(results).toHaveLength(6);
		for (const r of results) {
			const ins = s.edges.filter((e) => e.to === r.id);
			expect(ins, r.id).toHaveLength(1);
			expect(s.nodes.find((n) => n.id === ins[0].from)?.type, r.id).toBe('merge');
		}
	});

	it('個人', () => {
		expect(judge({ usage_type: 'personal', personal_commercial: false })).toBe('r_free');
		expect(judge({ usage_type: 'personal', personal_commercial: true, personal_revenue: 999 })).toBe('r_standard');
		expect(judge({ usage_type: 'personal', personal_commercial: true, personal_revenue: 1000 })).toBe('r_business');
	});

	it('企業: 人数・設立年数・地域・再配布・グループ会社・導入形態・キャンペーン', () => {
		const co = { usage_type: 'company', redistribute: false };
		expect(judge({ ...co, employees: 5, founded_years: 2 })).toBe('r_free');
		expect(judge({ ...co, employees: 5, founded_years: 2 }, { ...JP, region: 'US' })).toBe('r_standard');
		expect(judge({ ...co, employees: 5, founded_years: 8 })).toBe('r_standard');
		expect(judge({ ...co, employees: 5, founded_years: 8, redistribute: true })).toBe('r_custom');
		expect(judge({ ...co, employees: 300, affiliates: true })).toBe('r_enterprise');
		expect(judge({ ...co, employees: 300, affiliates: false })).toBe('r_enterprise');
		expect(judge({ ...co, employees: 100, deployment: 'cloud' })).toBe('r_business');
		expect(judge({ ...co, employees: 100, deployment: 'hybrid' })).toBe('r_enterprise');
		expect(judge({ ...co, employees: 30, deployment: 'cloud' }, { ...JP, campaign: true })).toBe('r_standard');
		expect(judge({ ...co, employees: 100, deployment: 'cloud' }, { ...JP, campaign: true })).toBe('r_business');
		// 大企業の境目はパラメーターで変わる
		expect(judge({ ...co, employees: 100, affiliates: false }, { ...JP, seat_threshold: 50 })).toBe('r_enterprise');
	});

	it('NPO: 任意団体は法人扱い、大きな NPO は商用扱い', () => {
		expect(judge({ usage_type: 'npo', npo_type: 'certified', npo_staff: 10 })).toBe('r_free');
		expect(judge({ usage_type: 'npo', npo_type: 'general', npo_staff: 10 })).toBe('r_standard');
		const big = walk(s, JP, { usage_type: 'npo', npo_type: 'certified', npo_staff: 80, redistribute: false }, 4);
		expect(big.current?.id).toBe('deployment');
		expect(big.visited).toContain('as_commercial');
		const vol = walk(s, JP, { usage_type: 'npo', npo_type: 'voluntary' }, 2);
		expect(vol.current?.id).toBe('employees');
		expect(vol.visited).toContain('as_corporate');
		expect(judge({ usage_type: 'npo', npo_type: 'voluntary', employees: 3, founded_years: 1, redistribute: false })).toBe(
			'r_free'
		);
	});

	it('教育機関と官公庁', () => {
		expect(judge({ usage_type: 'education', edu_purpose: 'class', students: 500 })).toBe('r_free');
		expect(judge({ usage_type: 'education', edu_purpose: 'class', students: 501 })).toBe('r_enterprise');
		expect(judge({ usage_type: 'education', edu_purpose: 'research', joint_research: false })).toBe('r_public');
		expect(judge({ usage_type: 'education', edu_purpose: 'research', joint_research: true, redistribute: true })).toBe(
			'r_custom'
		);
		expect(judge({ usage_type: 'education', edu_purpose: 'admin' })).toBe('r_public');
		expect(judge({ usage_type: 'government', gov_level: 'local' })).toBe('r_public');
		expect(judge({ usage_type: 'government', gov_level: 'local' }, { ...JP, region: 'EU' })).toBe('r_custom');
		expect(walk(s, JP, { usage_type: 'government', gov_level: 'agency' }, 2).current?.id).toBe('employees');
	});

	it('回答YAMLの _meta に判定が入り、合流ノードは回答に出ない', () => {
		const r = walk(s, JP, { usage_type: 'education', edu_purpose: 'admin' }, 100);
		expect(r.visited).toEqual(['start', 'region_gate', 'usage_type', 'usage_gate', 'edu_purpose', 'edu_gate', 'to_public', 'r_public']);
		const out = parse(buildAnswerYaml(s, JP, r, new Date(0)));
		expect(out._meta.result).toBe('r_public');
		expect(Object.keys(out)).toEqual(['_meta', 'usage_type', 'edu_purpose']);
	});

	it('割り込み: 特殊な条件が2つ以上になった時点で、残りの質問を省いて個別契約へ', () => {
		const US = { ...JP, region: 'US' };
		// 海外 + グループ会社 → 再配布の質問を飛ばして個別契約
		const r = walk(s, US, { usage_type: 'company', employees: 300, affiliates: true }, 100);
		expect(r.current).toBeNull();
		expect(r.outcome?.id).toBe('r_custom');
		expect(r.interruptedBy).toBe('special_case');
		expect(r.vars).toEqual({ special: 2 });
		expect(r.answered).toEqual(['usage_type', 'employees', 'affiliates']);
		expect(r.visited.slice(-4)).toEqual(['c_affiliates', 'special_case', 'to_custom', 'r_custom']);
		const out = parse(buildAnswerYaml(s, US, r, new Date(0)));
		expect(out._meta.interrupted_by).toBe('special_case');
		expect(out._meta.vars).toEqual({ special: 2 });
		// 1つだけなら割り込まない
		const jp = walk(s, JP, { usage_type: 'company', employees: 300, affiliates: true, redistribute: false }, 100);
		expect(jp.outcome?.id).toBe('r_enterprise');
		expect(jp.interruptedBy).toBeNull();
		expect(jp.vars).toEqual({ special: 1 });
		expect(judge({ usage_type: 'npo', npo_type: 'general', npo_staff: 80 }, US)).toBe('r_custom');
		expect(judge({ usage_type: 'education', edu_purpose: 'research', joint_research: true }, US)).toBe('r_custom');
	});

	const head = `id: t\nversion: 1\nnodes:\n  - { id: start, type: start }\n  - { id: q, type: question, answer: text }\n  - { id: done, type: result, label: 完了 }\n`;

	it('判定から線は出せず、判定に着かない終わり方は警告になる', () => {
		expect(errors(`${head}edges:\n  - { from: start, to: done }\n  - { from: done, to: q }`).join()).toContain('判定「done」から線は出せません');
		expect(warnings(`${head}edges:\n  - { from: start, to: q }`).join()).toContain('「q」の先に線がないため');
		expect(errors(head.replace('label: 完了 ', '') + 'edges:\n  - { from: start, to: done }').join()).toContain('label');
	});

	it('割り込み: 線は入れられず、条件で設問は参照できない。未定義の変数はエラー', () => {
		const base = `${head}  - { id: c, type: count, var: n }\n  - { id: i, type: interrupt, when: '$n >= 1' }\nvars:\n  n: 0\n`;
		const ok = `${base}edges:\n  - { from: start, to: q }\n  - { from: q, to: c }\n  - { from: c, to: done }\n  - { from: i, to: done }`;
		expect(errors(ok)).toEqual([]);
		expect(errors(`${ok}\n  - { from: q, to: i }`).join()).toContain('割り込みノードには線を入れられません');
		expect(errors(ok.replace("'$n >= 1'", "'q == 1'")).join()).toContain('設問「q」を参照できません');
		expect(errors(ok.replace("'$n >= 1'", "'$m >= 1'")).join()).toContain('変数「$m」');
		expect(errors(ok.replace('var: n', 'var: m')).join()).toContain('変数「m」');
		// 割り込み先は start から行けなくても、割り込みからたどり着ける
		expect(warnings(ok).join()).not.toContain('たどり着けません');
		// 割り込みは1回だけ
		const sc = parseSchema(ok).schema!;
		const r = walk(sc, {}, { q: 'x' }, 100);
		expect(r.visited).toEqual(['start', 'q', 'c', 'i', 'done']);
		expect(r.interruptedBy).toBe('i');
	});

	it('変数・パラメーターを使っているノードを探せる', () => {
		const u = refUsers(s, { kind: 'var', name: 'special' });
		expect(u.writes).toEqual(['c_overseas', 'c_affiliates', 'c_large_npo', 'c_joint', 'c_agency']);
		expect(u.reads).toEqual(['special_case']);
		expect(u.edges).toEqual([]);
		const p = refUsers(s, { kind: 'param', name: 'region' });
		expect(p.writes).toEqual([]);
		expect(p.reads).toEqual(['region_gate', 'startup_gate', 'gov_gate']);
		expect(p.edges).toHaveLength(3);
		expect(refUsers(s, { kind: 'param', name: 'campaign' }).reads).toEqual(['deployment_gate']);
	});

	it('質問エディタの書き戻し: 項目・選択肢・uid の変更', () => {
		let t = setNodeField(licenseText, 'employees', 'label', '社員は何人?');
		t = setNodeField(t, 'employees', 'required', false);
		t = setNodeField(t, 'employees', 'description', null);
		let sc = parseSchema(t).schema!;
		let n = sc.nodes.find((x) => x.id === 'employees')!;
		expect(n.label).toBe('社員は何人?');
		expect(n.required).toBe(false);
		expect(n.description).toBeUndefined();
		// 追加した項目はラベルの近くに入り、コメントは残る
		expect(t).toContain('    label: 社員は何人?\n    help: 役員も含みます。任意団体や独立行政法人の場合は、団体全体の人数です。\n    answer: number\n    required: false');
		t = setNodeField(t, 'affiliates', 'description', '子会社を含む');
		expect(t).toContain('    label: グループ会社や子会社でも使いますか?\n    description: 子会社を含む\n    help: 親会社・子会社・関連会社など、資本関係のある別の会社の人も使う場合は「はい」です。\n    answer: boolean');
		expect(t).toContain('# Kumo Studio');

		t = setNodeOptions(t, 'deployment', [
			{ value: 'cloud', label: 'クラウド' },
			{ value: 'onprem', label: 'onprem' }
		]);
		expect(t).toContain('- { value: cloud, label: クラウド }\n      - { value: onprem }');
		sc = parseSchema(t).schema!;
		expect(sc.nodes.find((x) => x.id === 'deployment')!.options).toEqual([
			{ value: 'cloud', label: 'クラウド' },
			{ value: 'onprem', label: 'onprem' }
		]);

		t = renameNode(t, 'employees', 'headcount');
		const r = parseSchema(t);
		expect(r.problems.filter((p) => p.level === 'error')).toEqual([]);
		expect(t).toContain("when: 'headcount < ::seat_threshold'");
		expect(t).toContain('{ from: as_corporate, to: headcount }');
		expect(t).not.toMatch(/\bemployees\b/);
		// 既にある uid には変えない
		expect(renameNode(t, 'headcount', 'affiliates')).toBe(t);
		n = r.schema!.nodes.find((x) => x.id === 'headcount')!;
		expect(n.required).toBe(false);
	});

	it('ノードが書かれているYAMLの範囲を求められる', () => {
		const at = locateNode(licenseText, 'special_case')!;
		const chunk = licenseText.slice(at.from, at.to);
		expect(chunk.startsWith('id: special_case')).toBe(true);
		expect(chunk).toContain("when: '$special >= 2'");
		expect(chunk).not.toContain('edges');
		expect(locateNode(licenseText, 'nope')).toBeNull();
	});

	it('$変数は名前変更で書き換えられない', () => {
		expect(rewriteRefs('$region > 1 && region == 2', (r) => (r.kind === 'bare' ? 'area' : null))).toBe('$region > 1 && area == 2');
		expect(evaluate(parseExpr('$n >= 2'), { answers: {}, params: {}, nodeIds: new Set(), vars: { n: 2 } })).toBe(true);
	});

	it('合流: 出力は1本まで、入力1本以下は警告、条件式からは参照できない', () => {
		const m = `${head}  - { id: m, type: merge }\n  - { id: g, type: match }\n`;
		expect(errors(`${m}edges:\n  - { from: start, to: q }\n  - { from: q, to: m }\n  - { from: m, to: done }\n  - { from: m, to: g }`).join()).toContain(
			'分岐できるのは match だけ'
		);
		expect(warnings(`${m}edges:\n  - { from: start, to: q }\n  - { from: q, to: m }\n  - { from: m, to: g }\n  - { from: g, to: done, when: else }`).join()).toContain(
			'合流「m」に入る線が1本です'
		);
		expect(errors(`${m}edges:\n  - { from: start, to: q }\n  - { from: q, to: m }\n  - { from: m, to: g }\n  - { from: g, to: done, when: 'm == 1' }`).join()).toContain(
			'設問ではない'
		);
	});
});

describe('質問ノードの大きさ', () => {
	it('短い質問は1行、長い質問は2行ぶんの高さ。3行以上にはならない', async () => {
		const { nodeSize, textLines, NODE_H, LINE_H, QUESTION_W } = await import('./layout');
		expect(textLines('何歳ですか?', 204)).toBe(1);
		expect(textLines('自社の製品やサービスに組み込んで、第三者に配布しますか?', 204)).toBe(2);
		expect(textLines('あ'.repeat(200), 204)).toBe(2);
		const text = (label: string) =>
			`id: t\nversion: 1\nnodes:\n  - { id: start, type: start }\n  - { id: q, type: question, answer: text, label: '${label}' }\nedges:\n  - { from: start, to: q }`;
		const size = (label: string) => {
			const s = parseSchema(text(label)).schema!;
			return nodeSize(s, s.nodes[1]);
		};
		expect(size('何歳ですか?')).toEqual({ w: QUESTION_W, h: NODE_H });
		expect(size('Kumo Studio を使った仕事の年間売上はいくらですか?(万円)')).toEqual({ w: QUESTION_W, h: NODE_H + LINE_H });
	});
});

describe('条件式の参照チェック(分岐と割り込みで共通)', () => {
	const text = (params: string, when: string) => `id: t
version: 1
params:
${params}
vars:
  n: 0
nodes:
  - { id: start, type: start }
  - { id: c, type: count, var: n }
  - { id: q, type: question, answer: text }
  - { id: i, type: interrupt, when: '${when}' }
  - { id: r, type: result, label: R }
edges:
  - { from: start, to: c }
  - { from: c, to: q }
  - { from: q, to: r }
  - { from: i, to: r }
`;
	const vip = '  vip: { type: boolean, default: true }';

	it('割り込みの条件でも、パラメーターを素の名前で書ける(注意は出すがエラーにしない)', () => {
		const r = parseSchema(text(vip, 'vip == true && $n >= 1'));
		expect(hasErrors(r.problems)).toBe(false);
		expect(r.problems.some((p) => p.level === 'warning' && p.message.includes('::vip'))).toBe(true);
		// 実際の動きとも合っている
		expect(walk(r.schema!, { vip: true }, {}, 0).interruptedBy).toBe('i');
	});

	it('割り込みの条件でも、グラフ名の違う参照や設問への参照はエラー', () => {
		const messages = (when: string) =>
			parseSchema(text(vip, when))
				.problems.filter((p) => p.level === 'error')
				.map((p) => p.message);
		expect(messages('other::vip == true')[0]).toContain('グラフ名がこのスキーマの id');
		expect(messages('q == "a"')[0]).toContain('設問「q」を参照できません');
		expect(messages('nothing == 1')[0]).toContain('というノードもパラメーターもありません');
	});

	it('予約語はパラメーター名にできない(条件式の演算子と区別できなくなる)', () => {
		const r = parseSchema(text('  contains: { type: text }', '$n >= 1'));
		expect(r.problems.some((p) => p.level === 'error' && p.message.includes('予約語'))).toBe(true);
		expect(r.schema!.params).toHaveLength(0);
	});
});

describe('ヘルプ(help)', () => {
	const src = `id: h
version: '1'
nodes:
  - { id: start, type: start }
  - id: kind
    type: question
    label: 立場は?
    help: 勤め先の立場を選びます
    answer: select
    options:
      - { value: personal, label: 個人, help: 個人事業主もこちら }
      - { value: company, label: 企業 }
edges:
  - { from: start, to: kind }
`;
	it('質問と選択肢の help を読む', () => {
		const node = parseSchema(src).schema!.nodes.find((n) => n.id === 'kind')!;
		expect(node.help).toBe('勤め先の立場を選びます');
		expect(node.options).toEqual([
			{ value: 'personal', label: '個人', help: '個人事業主もこちら' },
			{ value: 'company', label: '企業' }
		]);
	});
	it('GUI で選択肢を書き換えても、選択肢の help は消えない', () => {
		const node = parseSchema(src).schema!.nodes.find((n) => n.id === 'kind')!;
		const next = setNodeOptions(src, 'kind', node.options!.map((o, i) => (i === 1 ? { ...o, label: '企業・法人' } : o)));
		const opts = parseSchema(next).schema!.nodes.find((n) => n.id === 'kind')!.options;
		expect(opts?.[0].help).toBe('個人事業主もこちら');
		expect(opts?.[1].label).toBe('企業・法人');
	});
	it('ライセンス判定テンプレートの「個人」に個人事業主のヘルプがある', () => {
		const t = readFileSync('src/lib/templates/license.yaml', 'utf8');
		const q = parseSchema(t).schema!.nodes.find((n) => n.id === 'usage_type')!;
		expect(q.options?.find((o) => o.value === 'personal')?.help).toContain('個人事業主');
	});
});

describe('計算(四則演算・? :・加算の式・判定の {{ }})', () => {
	const scope = (answers: Record<string, Value>, vars: Record<string, number> = {}): Scope => ({
		answers,
		params: {},
		nodeIds: new Set(Object.keys(answers)),
		vars
	});
	const val = (src: string, answers: Record<string, Value> = {}, vars: Record<string, number> = {}) =>
		calc(parseExpr(src), scope(answers, vars));

	it('四則演算は掛け算・割り算が先で、未回答や 0 での割り算は null', () => {
		expect(val('1 + 2 * 3')).toBe(7);
		expect(val('(1 + 2) * 3')).toBe(9);
		expect(val('10 - 4 - 3')).toBe(3);
		expect(val('grade -6', { grade: 10 })).toBe(4);
		expect(val('-x * 2', { x: 3 })).toBe(-6);
		expect(val('x + 1', { x: null })).toBeNull();
		expect(val('1 / 0')).toBeNull();
		expect(val('"a" + 1')).toBeNull();
	});
	it('「? :」は右から結びつき、条件で使える', () => {
		expect(val('c == "a" ? 1 : c == "b" ? 2 : 3', { c: 'b' })).toBe(2);
		expect(val('c == "a" ? 1 : c == "b" ? 2 : 3', { c: 'z' })).toBe(3);
		expect(val('f ? "あり" : "なし"', { f: false })).toBe('なし');
		expect(evaluate(parseExpr('age + 1 > 20'), scope({ age: 20 }))).toBe(true);
		expect(val('$p * 0.5', {}, { p: 100 })).toBe(50);
	});
	it('文中の {{ }} を埋める。数値は四捨五入して区切る', () => {
		expect(fillTemplate('年額 {{ $p }} 円 / {{ x ? "あり" : "なし" }}', scope({ x: true }, { p: 12345.6 }))).toBe(
			'年額 12,346 円 / あり'
		);
		expect(fillTemplate('{{ y }}', scope({ y: null }))).toBe('—');
	});

	const src = `id: c
version: '1'
vars: { total: { default: 0 } }
nodes:
  - { id: start, type: start }
  - { id: n, type: question, answer: number }
  - { id: add, type: count, var: total, by: 'n * 100 + $total' }
  - { id: done, type: result, label: '合計 {{ $total }} 円', description: '{{ n }} 個' }
edges:
  - { from: start, to: n }
  - { from: n, to: add }
  - { from: add, to: done }
`;
	it('加算の by に式を書ける。判定の文は回答と変数で埋まる', () => {
		const sc = parseSchema(src).schema!;
		const r = walk(sc, {}, { n: 3 }, 9);
		expect(r.vars.total).toBe(300);
		expect(outcomeText(sc, {}, r, r.outcome?.label)).toBe('合計 300 円');
		expect(outcomeText(sc, {}, r, r.outcome?.description)).toBe('3 個');
	});
	it('by と {{ }} の式も検証し、使っている場所として探せる', () => {
		expect(errors(src.replace("by: 'n * 100 + $total'", "by: 'n *'"))[0]).toContain('by の式');
		expect(errors(src.replace("by: 'n * 100 + $total'", "by: 'zz'"))[0]).toContain('「zz」というノードもパラメーターもありません');
		expect(errors(src.replace("description: '{{ n }} 個'", "description: '{{ n + }} 個'"))[0]).toContain('{{ n + }}');
		expect(refUsers(parseSchema(src).schema!, { kind: 'var', name: 'total' })).toEqual({
			writes: ['add'],
			reads: ['add', 'done'],
			edges: []
		});
	});
	it('設問の uid を変えると、by と {{ }} の中の参照も書き換わる', () => {
		const t = renameNode(src, 'n', 'qty');
		expect(t).toContain("by: 'qty * 100 + $total'");
		expect(t).toContain("description: '{{ qty }} 個'");
		expect(errors(t)).toEqual([]);
	});
	it('自動車保険テンプレートで見積もりが出る', () => {
		const sc = parseSchema(readFileSync('src/lib/templates/car_insurance.yaml', 'utf8')).schema!;
		const r = walk(sc, { web_discount: true }, {
			license_color: 'gold', driver_age: 40, driver_scope: 'couple', age_limit: 'a35', car_class: 'compact',
			usage: 'leisure', mileage: 'm5000', has_prev: true, grade: 16, accidents: 0, property_limit: 'unlimited',
			injury: 'limit_50m', vehicle_type: 'economy', deductible: 'd5', lawyer: true, liability: false, rental: false,
			payment: 'annual'
		}, 999);
		expect(r.outcome?.id).toBe('quote');
		expect(outcomeText(sc, { web_discount: true }, r, r.outcome?.label)).toBe('お見積もり: 年額 29,771 円');
		// 内訳: 増減のあった加算ノードを通った順に。0 の項目(車両保険以外の特約など)は省く
		const [b] = breakdown(sc, r);
		expect(b.var).toBe('premium');
		expect(b.rows.map((x) => x.node)).toEqual([
			'p_base', 'p_coverage', 'p_vehicle', 'p_usage', 'p_driver', 'p_grade', 'p_gold', 'p_riders', 'p_web'
		]);
		expect(b.rows[0].delta).toBe(38000);
		// 最後に円未満を四捨五入しているので、行の合計と総額の差は 1 円未満
		expect(Number.isInteger(b.total)).toBe(true);
		expect(Math.abs(b.rows.reduce((t, x) => t + x.delta, 0) - b.total)).toBeLessThan(1);
	});
});

describe('テストケースYAML', () => {
	const load = (f: string) => readFileSync(`src/lib/templates/${f}`, 'utf8');
	it.each(['license', 'car_insurance', 'expo', 'konbini', 'survey'])('テンプレート %s のテストケースはすべて成功する', (f) => {
		const sc = parseSchema(load(`${f}.yaml`)).schema!;
		const file = parseTests(load(`${f}.tests.yaml`));
		expect(file.problems).toEqual([]);
		expect(file.schemaId).toBe(sc.id);
		expect(file.tests.length).toBeGreaterThan(0);
		for (const t of file.tests) {
			const r = runTest(sc, t);
			expect(r.checks.filter((c) => !c.ok), t.name).toEqual([]);
		}
	});

	const sc = parseSchema(load('survey.yaml')).schema!;
	const one = (body: string) => parseTests(`schema: sample\ntests:\n${body}`);
	it('期待と違えば失敗し、どこが違うかを返す', () => {
		const f = one(`  - name: x
    answers: { age: 2, guardian: 山田, plan: free }
    expect: { result: r_none, asked: [age, plan], not_asked: [guardian] }
`);
		const r = runTest(sc, f.tests[0]);
		expect(r.ok).toBe(false);
		expect(r.checks.filter((c) => !c.ok).map((c) => c.label)).toEqual(['期待の result r_none', '判定', '聞かれる設問', '聞かれない設問']);
		expect(f.tests[0].range).not.toBeNull();
	});
	it('回答の値の誤りと、必須の設問の回答漏れを見つける', () => {
		const f = one(`  - name: x
    answers: { age: "2", plan: gold, nothing: 1 }
`);
		const r = runTest(sc, f.tests[0]);
		const bad = r.checks.filter((c) => !c.ok).map((c) => `${c.label}:${c.actual}`);
		expect(bad).toContain('回答 age:2');
		expect(bad).toContain('回答 plan:gold');
		expect(bad).toContain('回答 nothing:設問がありません');
		expect(r.notes[0]).toContain('expect が書かれていない');
	});
	it('書き方の誤りは problems に出る', () => {
		expect(parseTests('tests: 3').problems[0]).toContain('配列');
		expect(parseTests('tests:\n  - name: a\n    answers: [1]').problems[0]).toContain('マッピング');
		expect(parseTests('tests: [').problems[0]).toContain('YAML構文エラー');
		expect(parseTests('').tests).toEqual([]);
	});
	it('回答し終えた結果をテストケースとして足すと、そのまま成功する', () => {
		const car = parseSchema(load('car_insurance.yaml')).schema!;
		const w = walk(car, { web_discount: true }, parseTests(load('car_insurance.tests.yaml')).tests[2].answers, 999);
		const text = appendTest('# 自分のテスト\nschema: car_insurance\ntests: []\n', car, '追加', { web_discount: true }, w);
		expect(text).toContain('# 自分のテスト');
		const f = parseTests(text);
		expect(f.tests[0].expect).toMatchObject({ result: 'quote', vars: { premium: 55090 } });
		expect(runTest(car, f.tests[0]).ok).toBe(true);
		expect(parseTests(appendTest('', car, '空から', {}, w)).tests).toHaveLength(1);
	});
});

describe('選択肢のデータ・関数・代入・入力チェック', () => {
	const head = `id: d
version: '1'
vars: { total: { default: 0 } }
nodes:
  - { id: start, type: start }
  - id: car
    type: question
    answer: select
    options:
      - { value: kei, label: 軽, data: { base: 100, rate: 0.5 } }
      - { value: suv, label: SUV, data: { base: 300, rate: 0.1 } }
  - id: extras
    type: question
    answer: multi_select
    required: false
    options:
      - { value: a, data: { price: 10 } }
      - { value: b, data: { price: 20 } }
  - { id: born, type: question, answer: date }
`;
	const tail = `
edges:
  - { from: start, to: car }
  - { from: car, to: extras }
  - { from: extras, to: born }
  - { from: born, to: c1 }
  - { from: c1, to: c2 }
  - { from: c2, to: done }
`;
	const nodes = (c1: string, c2: string, label = '{{ $total }}') => `${head}  - { id: c1, type: count, var: total, ${c1} }
  - { id: c2, type: count, var: total, ${c2} }
  - { id: done, type: result, label: '${label}' }${tail}`;
	const run = (text: string, answers: Record<string, Value>, today?: string) => {
		const sc = parseSchema(text).schema!;
		return { sc, w: walk(sc, {}, answers, 99, today) };
	};

	it('設問id.データ名 で選んだ選択肢の data を読む。複数選択は合計', () => {
		const text = nodes("by: 'car.base + extras.price'", "by: '$total * car.rate'");
		expect(errors(text)).toEqual([]);
		expect(run(text, { car: 'suv', extras: ['a', 'b'], born: '2000-01-01' }).w.vars.total).toBeCloseTo(363);
		expect(run(text, { car: 'kei', extras: [], born: '2000-01-01' }).w.vars.total).toBeCloseTo(150);
	});
	it('set は値を入れ直す。数値にならなければ変数はそのまま(skipped)', () => {
		const text = nodes("by: 'car.base'", "set: 'round($total * 1.055)'");
		const { w } = run(text, { car: 'suv', extras: null, born: '2000-01-01' });
		expect(w.vars.total).toBe(317);
		expect(w.steps.map((s) => s.delta)).toEqual([300, 17]);
		const none = run(nodes("by: 'car.base'", "set: 'extras.price * 2'"), { car: 'kei', extras: null, born: '2000-01-01' }).w;
		expect(none.vars.total).toBe(100);
		expect(none.steps[1]).toMatchObject({ delta: 0, skipped: true });
		expect(errors(nodes("by: 1, set: 2", "by: 1"))[0]).toContain('by と set は同時に書けません');
	});
	it('関数: round / floor / ceil / abs / min / max / count / years_between / today', () => {
		const s: Scope = { answers: { xs: ['a', 'b'], none: null }, params: {}, nodeIds: new Set(['xs', 'none']), today: '2027-03-31' };
		const v = (src: string) => calc(parseExpr(src), s);
		expect(v('round(2.5) + round(1.234, 2) + floor(1.9) + ceil(1.1) + abs(-3)')).toBeCloseTo(3 + 1.23 + 1 + 2 + 3);
		expect(v('min(3, 1, 2) + max(3, 1, 2)')).toBe(4);
		expect(v('count(xs) + count(none)')).toBe(2);
		expect(v('today()')).toBe('2027-03-31');
		expect(v('years_between("2000-04-01", today())')).toBe(26);
		expect(v('years_between("2000-03-31", today())')).toBe(27);
		expect(v('max(1, none)')).toBeNull();
		for (const src of ['nope(1)', 'round()', 'round(1, 2, 3)', 'min(1,']) expect(() => parseExpr(src), src).toThrow(ExprError);
		// 関数名は参照ではないので、名前の書き換えの対象にしない
		expect(rewriteRefs('round(a) + max(a, 1)', (r) => (r.kind === 'bare' && r.name === 'a' ? 'b' : 'X'))).toBe('round(b) + max(b, 1)');
		expect(rewriteRefs('car.base + car', (r) => (r.kind === 'bare' && r.name === 'car' ? 'auto' : null))).toBe('auto.base + auto');
	});
	it('today を渡すと、年齢の計算を固定できる', () => {
		const text = nodes("set: 'years_between(born, today())'", 'by: 0', '{{ $total }} 歳');
		const { sc, w } = run(text, { car: 'kei', extras: null, born: '1985-04-01' }, '2027-03-31');
		expect(outcomeText(sc, {}, w, w.outcome?.label)).toBe('41 歳');
	});
	it('data の欠けや、選択肢のない設問への .名前 はエラー', () => {
		expect(errors(nodes("by: 'car.price'", 'by: 1'))[0]).toContain('選択肢 kei、suv に data の「price」がありません');
		expect(errors(nodes("by: 'born.base'", 'by: 1'))[0]).toContain('選択肢のある設問');
	});
	it('GUI で選択肢を編集しても data は残る', () => {
		const text = nodes("by: 'car.base'", 'by: 1');
		const car = parseSchema(text).schema!.nodes.find((n) => n.id === 'car')!;
		const next = setNodeOptions(text, 'car', car.options!.map((o) => ({ ...o, label: `${o.label}!` })));
		expect(parseSchema(next).schema!.nodes.find((n) => n.id === 'car')!.options![1]).toEqual({
			value: 'suv', label: 'SUV!', data: { base: 300, rate: 0.1 }
		});
	});

	const q = (extra: string) => parseSchema(`id: v
version: '1'
nodes:
  - { id: start, type: start }
  - { id: x, type: question, ${extra} }
edges:
  - { from: start, to: x }
`);
	it('min / max / pattern で入力を確かめる', () => {
		const num = q('answer: number, min: 1, max: 20').schema!.nodes[1];
		expect(checkAnswer(num, 0)).toContain('1 以上');
		expect(checkAnswer(num, 21)).toContain('20 以下');
		expect(checkAnswer(num, 20)).toBeNull();
		const date = q('answer: date, min: 2027-01-01').schema!.nodes[1];
		expect(checkAnswer(date, '2026-12-31')).toContain('以降');
		expect(checkAnswer(date, '2027-01-01')).toBeNull();
		const zip = q("answer: text, pattern: '\\d{7}', required: false").schema!.nodes[1];
		expect(checkAnswer(zip, '123-4567')).toContain('形式');
		expect(checkAnswer(zip, '1234567')).toBeNull();
		expect(checkAnswer(zip, null)).toBeNull();
		const msgs = (extra: string) => q(extra).problems.map((p) => p.message).join('|');
		expect(msgs('answer: text, min: 1')).toContain('min は');
		expect(msgs('answer: number, pattern: x')).toContain('pattern は');
		expect(msgs("answer: text, pattern: '('")).toContain('正規表現として読めません');
		expect(msgs('answer: number, min: 5, max: 1')).toContain('min が max より大きく');
	});
});

describe('条件の値と分岐の抜けのチェック', () => {
	const g = (edges: string, extra = '') => `id: k
version: '1'
params: { region: { type: text, default: JP }, seats: { type: number, default: 1 } }
vars: { n: { default: 0 } }
nodes:
  - { id: start, type: start }
  - { id: plan, type: question, answer: select, options: [{ value: free }, { value: pro }, { value: team }] }
  - { id: tags, type: question, answer: multi_select, options: [{ value: a }, { value: b }] }
  - { id: age, type: question, answer: number }
  - { id: ok, type: question, answer: boolean }
  - { id: gate, type: match }
  - { id: r1, type: result, label: one }
  - { id: r2, type: result, label: two }
${extra}
edges:
  - { from: start, to: plan }
  - { from: plan, to: tags }
  - { from: tags, to: age }
  - { from: age, to: ok }
  - { from: ok, to: gate }
${edges}
`;
	const two = (when: string) => g(`  - { from: gate, to: r1, when: '${when}' }\n  - { from: gate, to: r2, when: else }`);
	it('選択肢に無い値との比較はエラー', () => {
		expect(errors(two('plan == "prp"'))[0]).toContain('「plan」の選択肢に "prp" はありません(選択肢: free / pro / team)');
		expect(errors(two('"prp" != plan'))[0]).toContain('"prp" はありません');
		expect(errors(two('tags contains "c"'))[0]).toContain('「tags」の選択肢に "c" はありません');
		expect(errors(two('plan == "pro" && tags contains "a"'))).toEqual([]);
	});
	it('種類の合わない比較はエラー', () => {
		expect(errors(two('age > "20"'))[0]).toContain('「age」は数値なので、"20" とは比べられません');
		expect(errors(two('ok == "yes"'))[0]).toContain('はい/いいえ');
		expect(errors(two('::region == 5'))[0]).toContain('「::region」は文字列');
		expect(errors(two('::seats >= "3"'))[0]).toContain('「::seats」は数値');
		expect(errors(two('$n == "2"'))[0]).toContain('「$n」は数値');
		expect(errors(two('tags == "a"'))[0]).toContain('contains を使ってください');
		expect(errors(two('plan contains "pro"'))[0]).toContain('== を使ってください');
		expect(errors(two('age >= 20 && ok == true && ::region != "US" && $n < 2'))).toEqual([]);
	});
	it('数値の選択肢への大小比較は、選択肢に無い値でもよい', () => {
		const t = `id: n
version: '1'
nodes:
  - { id: start, type: start }
  - { id: level, type: question, answer: select, options: [{ value: 1 }, { value: 2 }, { value: 3 }] }
  - { id: gate, type: match }
  - { id: r1, type: result, label: one }
  - { id: r2, type: result, label: two }
edges:
  - { from: start, to: level }
  - { from: level, to: gate }
  - { from: gate, to: r1, when: 'WHEN' }
  - { from: gate, to: r2, when: else }
`;
		expect(errors(t.replace('WHEN', 'level >= 2.5'))).toEqual([]);
		expect(errors(t.replace('WHEN', 'level == 4'))[0]).toContain('選択肢に 4 はありません');
	});
	it('回答の種類を変えると、合わない入力チェックは消える', () => {
		const t = `id: n
version: '1'
nodes:
  - { id: start, type: start }
  - { id: x, type: question, answer: number, min: 1, max: 9 }
edges:
  - { from: start, to: x }
`;
		const next = setNodeField(t, 'x', 'answer', 'text');
		expect(next).not.toContain('min');
		expect(errors(next)).toEqual([]);
	});
	it('加算の式・判定の文・割り込みの条件でも調べる', () => {
		const c = g(
			`  - { from: gate, to: c, when: else }\n  - { from: c, to: r1 }`,
			`  - { id: c, type: count, var: n, by: 'plan == "gold" ? 1 : 0' }\n  - { id: i, type: interrupt, when: '$n >= "2"' }`
		);
		const es = errors(c);
		expect(es.some((m) => m.includes('加算「c」') && m.includes('"gold" はありません'))).toBe(true);
		expect(es.some((m) => m.includes('割り込み「i」') && m.includes('「$n」は数値'))).toBe(true);
	});
	it('else が無く、当てはまらない選択肢があれば注意する', () => {
		const w = warnings(g(`  - { from: gate, to: r1, when: 'plan == "free"' }\n  - { from: gate, to: r2, when: 'plan == "pro"' }`));
		expect(w.some((m) => m.includes('match「gate」: 「plan」が team のとき'))).toBe(true);
		const b = warnings(g(`  - { from: gate, to: r1, when: 'ok' }`));
		expect(b.some((m) => m.includes('「ok」が いいえ のとき'))).toBe(true);
		const full = warnings(g(`  - { from: gate, to: r1, when: 'plan == "free"' }\n  - { from: gate, to: r2, when: 'plan != "free"' }`));
		expect(full.some((m) => m.includes('どの線にも当てはまらず'))).toBe(false);
	});
});

describe('テストケース: 入力チェックと today', () => {
	it('min / max に合わない回答は失敗、数値にならない加算は知らせる', () => {
		const car = parseSchema(readFileSync('src/lib/templates/car_insurance.yaml', 'utf8')).schema!;
		const base = parseTests(readFileSync('src/lib/templates/car_insurance.tests.yaml', 'utf8')).tests[0];
		const r = runTest(car, { ...base, answers: { ...base.answers, grade: 21, postal_code: '100-0001' }, expect: {} });
		const bad = r.checks.filter((c) => !c.ok).map((c) => `${c.label}: ${c.actual}`);
		expect(bad).toEqual(['回答 postal_code: 100-0001: 入力の形式が正しくありません', '回答 grade: 21: 20 以下で入力してください']);
		expect(parseTests('tests:\n  - { name: a, today: 2027/01/01 }').problems[0]).toContain('today は、実在する日付');
		expect(parseTests('tests:\n  - { name: a, today: 2027-01-01 }').tests[0].today).toBe('2027-01-01');
	});
});

describe('AI用プロンプト', () => {
	const dir = 'src/lib/prompts/';
	const read = (f: string) => readFileSync(dir + f, 'utf8');
	const files = ['lite.md', 'design.md', 'tests.md', 'reference.md'];
	const blocks = (md: string) => [...md.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]);
	const schemas = new Map<string, ReturnType<typeof parseSchema>['schema']>();

	it('例のスキーマは、エラーも注意も無く読める', () => {
		let n = 0;
		for (const f of files) {
			for (const b of blocks(read(f)).filter((b) => /^id: /m.test(b) && /^edges:/m.test(b))) {
				const r = parseSchema(b);
				expect(r.problems.map((p) => p.message), `${f}: ${r.schema?.id}`).toEqual([]);
				if (f !== 'lite.md') schemas.set(r.schema!.id, r.schema);
				n++;
			}
		}
		expect(n).toBe(5);
	});
	it('例のテストケースは、すべて成功する', () => {
		const t = blocks(read('tests.md')).find((b) => b.startsWith('schema:'))!;
		const parsed = parseTests(t);
		expect(parsed.problems).toEqual([]);
		const schema = schemas.get(parsed.schemaId!)!;
		for (const c of parsed.tests) {
			const r = runTest(schema, c);
			expect(r.checks.filter((x) => !x.ok), c.name).toEqual([]);
		}
		expect(parsed.tests.length).toBe(5);
	});
	it('部品の例の計算と割り込みが、説明どおりに動く', () => {
		const fee = schemas.get('shipping_fee')!;
		const w = walk(fee, { member: true }, { size: 'm', area: 'far', options: ['cool', 'time'] }, 99);
		// (1200 + 1200 × 0.3 + 400) × 0.9 = 1764
		expect(w.vars.fee).toBe(1764);
		expect(walk(fee, { member: false }, { size: 's', area: 'near', options: null }, 99).vars.fee).toBe(800);
		const risk = schemas.get('risk_check')!;
		const r = walk(risk, {}, { overseas: true, users: 5000, resale: false }, 99);
		expect(r.interruptedBy).toBe('too_many');
		expect(r.outcome?.id).toBe('r_consult');
		expect(r.answered).toEqual(['overseas', 'users']);
		expect(walk(risk, {}, { overseas: true, users: 10, resale: false }, 99).outcome?.id).toBe('r_ok');
	});
	it('簡易版の例は、チャット版の完全な例と同じ判定になる', () => {
		const lite = parseSchema(blocks(read('lite.md'))[0]).schema!;
		const full = schemas.get('return_request')!;
		const cases: Record<string, Value>[] = [
			{ reason: 'defect', days: 10, symptom: 'x', choice: 'refund' },
			{ reason: 'defect', days: 400, symptom: 'x' },
			{ reason: 'wrong', days: 3, choice: 'exchange' },
			{ reason: 'mind', days: 31 },
			{ reason: 'mind', days: 30, opened: true },
			{ reason: 'mind', days: 30, opened: false, choice: 'refund' }
		];
		for (const a of cases) {
			expect(walk(lite, {}, a, 99).outcome?.id, JSON.stringify(a)).toBe(walk(full, { days_limit: 30 }, a, 99).outcome?.id);
		}
	});
});

describe('scopeAt(ノードの時点で使える値)', () => {
	const yaml = `
id: g
version: '1'
params:
  limit: { type: number, default: 3 }
vars:
  score: { default: 0 }
  other: { default: 5 }
nodes:
  - { id: s, type: start }
  - id: plan
    type: question
    answer: select
    options:
      - { value: a, label: A, data: { price: 1, tag: x } }
      - { value: b, label: B, data: { price: 2 } }
  - { id: m, type: match }
  - { id: extra, type: question, answer: number }
  - { id: add, type: count, var: score, by: 'extra' }
  - { id: j, type: merge }
  - { id: bump, type: count, var: other }
  - { id: done, type: result, label: 'ok' }
  - { id: irq, type: interrupt, when: '$other > 10' }
edges:
  - { from: s, to: plan }
  - { from: plan, to: m }
  - { from: m, to: extra, when: 'plan == "a"' }
  - { from: m, to: j, when: else }
  - { from: extra, to: add }
  - { from: add, to: j }
  - { from: j, to: bump }
  - { from: bump, to: done }
  - { from: irq, to: done }
`;
	const parsed = parseSchema(yaml);
	const schema = parsed.schema!;
	it('スキーマに問題がない', () => expect(parsed.problems).toEqual([]));
	it('上流の設問だけが入り、通らない経路があれば maybe', () => {
		const s = scopeAt(schema, 'j');
		expect(s.questions.map((q) => [q.node.id, q.maybe])).toEqual([
			['plan', false],
			['extra', true]
		]);
		expect(s.params.map((p) => p.name)).toEqual(['limit']);
	});
	it('data は全部の選択肢にそろっているものだけ', () => {
		expect(scopeAt(schema, 'm').questions[0].props).toEqual(['price']);
	});
	it('自分自身の回答は含まない', () => {
		expect(scopeAt(schema, 'plan').questions).toEqual([]);
	});
	it('変数は上流の加算ノードを書き手として示す', () => {
		const w = Object.fromEntries(scopeAt(schema, 'done').vars.map((v) => [v.def.name, v.writers]));
		expect(w).toEqual({ score: ['add'], other: ['bump'] });
		// 割り込みからも来られるので、done では plan も未回答のことがある
		expect(scopeAt(schema, 'done').questions.every((q) => q.maybe)).toBe(true);
	});
	it('割り込みでは設問を読めず、変数は全部の加算が書き手になりうる', () => {
		const s = scopeAt(schema, 'irq');
		expect(s.noQuestions).toBe(true);
		expect(s.questions).toEqual([]);
		expect(s.vars.find((v) => v.def.name === 'other')!.writers).toEqual(['bump']);
	});
});

describe('walkForm(一画面で答える)', () => {
	const yaml = `
id: f
version: '1'
nodes:
  - { id: s, type: start }
  - { id: kind, type: question, answer: select, options: [{ value: a, label: A }, { value: b, label: B }] }
  - { id: m, type: match }
  - { id: age, type: question, answer: number, min: 0 }
  - { id: memo, type: question, answer: text, required: false }
  - { id: ra, type: result, label: 'A です' }
  - { id: rb, type: result, label: 'B です' }
edges:
  - { from: s, to: kind }
  - { from: kind, to: m }
  - { from: m, to: age, when: 'kind == "a"' }
  - { from: m, to: rb, when: else }
  - { from: age, to: memo }
  - { from: memo, to: ra }
`;
	const schema = parseSchema(yaml).schema!;
	const run = (answers: Record<string, Value>) => walkForm(schema, {}, answers);
	it('決まっていない設問を読む分岐で止まり、その先は出さない', () => {
		const r = run({});
		expect(r.current?.id).toBe('kind');
		expect(r.answered).toEqual(['kind']);
		expect(r.pending).toEqual(['kind']);
		// 枝が別々の判定へ向かい合流しないので、そこで止まる
		expect(r.gaps).toEqual([{ index: 1, node: 'm', reads: ['kind'], end: true }]);
	});
	it('分岐が読まない必須の設問が空でも、先の設問は出る。判定は全部決まるまで出さない', () => {
		const r = run({ kind: 'a' });
		expect(r.answered).toEqual(['kind', 'age', 'memo']);
		expect(r.current?.id).toBe('age');
		expect(r.outcome).toBeNull();
	});
	it('分岐が決まると、その先の設問だけが並ぶ', () => {
		const r = run({ kind: 'b', age: 20 });
		expect(r.answered).toEqual(['kind']);
		expect(r.outcome?.id).toBe('rb');
	});
	it('任意の設問は空でも通り抜けて判定まで進む', () => {
		const r = run({ kind: 'a', age: 20 });
		expect(r.answered).toEqual(['kind', 'age', 'memo']);
		expect(r.outcome?.id).toBe('ra');
	});
	it('入力チェックに通らない設問で止まる', () => {
		const r = run({ kind: 'a', age: -1 });
		expect(r.current?.id).toBe('age');
		expect(r.outcome).toBeNull();
	});
	it('一問ずつで全部答えたときと同じ結果になる', () => {
		const answers = { kind: 'a', age: 20, memo: 'x' };
		expect(run(answers)).toEqual(walk(schema, {}, answers, 3));
	});
	it('加算の式が決まっていない設問を読むときは、変数がわからないまま先へ進む', () => {
		const s2 = parseSchema(`
id: c
version: '1'
vars:
  total: { default: 0 }
nodes:
  - { id: s, type: start }
  - { id: name, type: question, answer: text }
  - { id: n, type: question, answer: number }
  - { id: add, type: count, var: total, by: 'n * 2' }
  - { id: g, type: match }
  - { id: big, type: question, answer: text }
  - { id: next, type: question, answer: text }
  - { id: r, type: result, label: '{{ $total }}' }
edges:
  - { from: s, to: name }
  - { from: name, to: n }
  - { from: n, to: add }
  - { from: add, to: next }
  - { from: next, to: g }
  - { from: g, to: big, when: '$total > 10' }
  - { from: g, to: r, when: else }
  - { from: big, to: r }
`).schema!;
		// 数が空でも、その先の設問は出る。変数を読む分岐は決まらないが、合流点が判定なのでそこで止まる
		const r = walkForm(s2, {}, {});
		expect(r.answered).toEqual(['name', 'n', 'next']);
		expect(r.current?.id).toBe('name');
		expect(r.gaps).toEqual([{ index: 3, node: 'g', reads: [], end: false }]);
		expect(r.outcome).toBeNull();
		// 値のわからない変数は、回答YAMLでは null
		expect(r.unknownVars).toEqual(['total']);
		expect(buildAnswerYaml(s2, {}, r, new Date(0))).toContain('total: null');
		// 数が決まれば変数も決まり、分岐の先が出る。名前が空のうちは判定を出さない
		const r2 = walkForm(s2, {}, { n: 6 });
		expect(r2.answered).toEqual(['name', 'n', 'next', 'big']);
		expect(r2.vars.total).toBe(12);
		expect(r2.gaps).toEqual([]);
		expect(r2.outcome).toBeNull();
		expect(walkForm(s2, {}, { name: 'a', n: 3, next: 'b' }).outcome?.id).toBe('r');
	});
	describe('決まらない分岐の合流点から先', () => {
		const s3 = parseSchema(`
id: j
version: '1'
nodes:
  - { id: s, type: start }
  - { id: has, type: question, answer: boolean }
  - { id: m, type: match }
  - { id: grade, type: question, answer: number }
  - { id: limit, type: question, answer: number }
  - { id: m2, type: match }
  - { id: extra, type: question, answer: text }
  - { id: last, type: question, answer: text }
  - { id: r, type: result, label: ok }
edges:
  - { from: s, to: has }
  - { from: has, to: m }
  - { from: m, to: grade, when: 'has' }
  - { from: m, to: limit, when: else }
  - { from: grade, to: limit }
  - { from: limit, to: m2 }
  - { from: m2, to: extra, when: 'has && grade > 5' }
  - { from: m2, to: last, when: else }
  - { from: extra, to: last }
  - { from: last, to: r }
`).schema!;
		it('どの枝でも通る質問は、分岐が決まる前から出る。枝の中の質問は出さない', () => {
			const r = walkForm(s3, {}, {});
			expect(r.answered).toEqual(['has', 'limit', 'last']);
			expect(r.current?.id).toBe('has');
			// 枝の質問(grade)を読む2つ目の分岐も決まらず、その枝も飛ばす
			expect(r.gaps).toEqual([
				{ index: 1, node: 'm', reads: ['has'], end: false },
				{ index: 2, node: 'm2', reads: ['has', 'grade'], end: false }
			]);
			expect(r.outcome).toBeNull();
		});
		it('分岐が決まると、枝の質問が元の位置に入る', () => {
			const r = walkForm(s3, {}, { has: true, limit: 1, last: 'x' });
			expect(r.answered).toEqual(['has', 'grade', 'limit', 'last']);
			expect(r.current?.id).toBe('grade');
			expect(r.gaps).toEqual([{ index: 3, node: 'm2', reads: ['grade'], end: false }]);
			const done = walkForm(s3, {}, { has: true, grade: 7, limit: 1, extra: 'e', last: 'x' });
			expect(done.answered).toEqual(['has', 'grade', 'limit', 'extra', 'last']);
			expect(done.gaps).toEqual([]);
			expect(done.outcome?.id).toBe('r');
		});
		it('合流点を求める', () => {
			expect(mergePoint(s3, 'm')).toEqual({ at: 'limit', between: new Set(['grade']) });
			expect(mergePoint(s3, 'm2')).toEqual({ at: 'last', between: new Set(['extra']) });
			// 2つの判定へ別れる分岐は合流しない
			expect(mergePoint(schema, 'm')).toBeNull();
		});
		it('枝の中で割り込みが起きるかもしれないなら、飛ばさずに止まる', () => {
			const s4 = parseSchema(`
id: k
version: '1'
vars:
  score: { default: 0 }
nodes:
  - { id: s, type: start }
  - { id: has, type: question, answer: boolean }
  - { id: m, type: match }
  - { id: add, type: count, var: score, by: 5 }
  - { id: after, type: question, answer: text }
  - { id: r, type: result, label: ok }
  - { id: stopper, type: interrupt, when: '$score >= 5' }
  - { id: r2, type: result, label: stopped }
edges:
  - { from: s, to: has }
  - { from: has, to: m }
  - { from: m, to: add, when: 'has' }
  - { from: m, to: after, when: else }
  - { from: add, to: after }
  - { from: after, to: r }
  - { from: stopper, to: r2 }
`).schema!;
			const r = walkForm(s4, {}, {});
			expect(r.answered).toEqual(['has']);
			expect(r.gaps).toEqual([{ index: 1, node: 'm', reads: ['has'], end: true }]);
		});
	});
	it('自動車保険: 契約者の情報が空でも、分岐を読むまでの質問は全部出る', () => {
		const car = parseSchema(readFileSync(new URL('../templates/car_insurance.yaml', import.meta.url), 'utf8')).schema!;
		const r = walkForm(car, initialParams(car, new URLSearchParams()), {});
		expect(r.answered[0]).toBe('holder_name');
		expect(r.current?.id).toBe('holder_name');
		// 前の保険の有無・車両保険の種類が決まらなくても、合流した先の質問(対物賠償・支払い方法など)まで出る
		expect(r.answered).toContain('property_limit');
		expect(r.answered).toContain('payment');
		expect(r.answered).not.toContain('grade');
		expect(r.answered).not.toContain('deductible');
		expect(r.gaps.map((g) => g.node)).toEqual(['prev_gate', 'vehicle_gate']);
		expect(r.unknownVars).toEqual(['premium']);
		expect(r.outcome).toBeNull();
	});
});

describe('値の種類のチェック(検証を通るのに実行すると黙って失敗する式を見つける)', () => {
	const base = (when: string, by: string, desc: string) => `
id: p
version: '1'
params:
  name: { type: text, default: x }
  flag: { type: boolean, default: true }
vars:
  v: { default: 0 }
nodes:
  - { id: s, type: start }
  - { id: num, type: question, answer: number }
  - { id: txt, type: question, answer: text }
  - { id: yes, type: question, answer: boolean }
  - { id: sel, type: question, answer: select, options: [{ value: a, label: A, data: { price: 1, tag: x } }, { value: b, label: B, data: { price: 2, tag: y } }] }
  - { id: nsel, type: question, answer: select, options: [{ value: 1, label: one }, { value: 2, label: two }] }
  - { id: mul, type: question, answer: multi_select, options: [{ value: a, label: A, data: { w: 1 } }, { value: b, label: B, data: { w: 2 } }] }
  - { id: day, type: question, answer: date }
  - { id: c, type: count, var: v, by: '${by}' }
  - { id: m, type: match }
  - { id: r1, type: result, label: hit, description: '${desc}' }
  - { id: r2, type: result, label: miss }
edges:
  - { from: s, to: num }
  - { from: num, to: txt }
  - { from: txt, to: yes }
  - { from: yes, to: sel }
  - { from: sel, to: nsel }
  - { from: nsel, to: mul }
  - { from: mul, to: day }
  - { from: day, to: c }
  - { from: c, to: m }
  - { from: m, to: r1, when: '${when}' }
  - { from: m, to: r2, when: else }
`;
	const errs = (when: string, by = '1', desc = 'x') =>
		parseSchema(base(when, by, desc)).problems.filter((p) => p.level === 'error').map((p) => p.message);
	it.each([
		['文字列をつなぐ計算', 'true', '1', '{{ "n=" + num }}', '計算(+ - * /)に使えません'],
		['テキストの計算', 'txt * 2 > 0', '1', 'x', '「txt」は文字列'],
		['選択肢(文字列)の計算', 'sel + 1 > 0', '1', 'x', '「sel」は文字列'],
		['複数選択の計算', 'mul + 1 > 0', '1', 'x', '「mul」は複数選択'],
		['はい/いいえ の計算', 'yes + 1 > 0', '1', 'x', '「yes」は「はい/いいえ」の値'],
		['data の文字列の計算', 'sel.tag * 2 > 0', '1', 'x', '「sel.tag」は文字列'],
		['加算の量が文字列', 'true', 'txt', 'x', '加算の量に使えません'],
		['加算の量が条件', 'true', 'num > 3', 'x', '加算の量に使えません'],
		['条件が数値', 'num', '1', 'x', 'そのままでは条件になりません'],
		['条件がテキスト', 'txt', '1', 'x', 'そのままでは条件になりません'],
		['条件が複数選択', 'mul', '1', 'x', 'そのままでは条件になりません'],
		['条件がテキストのパラメーター', '::name', '1', 'x', '「::name」は文字列'],
		['&& の片方が数値', 'yes && num', '1', 'x', '「num」は数値'],
		['! のあとが数値', '!num', '1', 'x', '「num」は数値'],
		['「? :」の条件が数値', '(num ? 1 : 0) == 1', '1', 'x', '「num」は数値'],
		['数値とテキストの比較', 'num == txt', '1', 'x', '比べても当てはまりません'],
		['数値と選択肢の大小', 'num > sel', '1', 'x', '比べても当てはまりません'],
		['はい/いいえ の大小', 'yes > false', '1', 'x', '大小を比べられません'],
		['数値に contains', 'num contains 5', '1', 'x', 'contains は複数選択'],
		['round() に文字列', 'round(txt) == 1', '1', 'x', 'round() の引数'],
		['count() に 1 つ選ぶ設問', 'count(sel) == 1', '1', 'x', 'count() は複数選択'],
		['years_between() に数値', 'years_between(num, today()) > 0', '1', 'x', 'years_between() には日付'],
		['data の数値と文字列の比較', 'sel.price == "1"', '1', 'x', '「sel.price」は数値']
	])('%s はエラー', (_, when, by, desc, msg) => {
		expect(errs(when, by, desc).join('\n')).toContain(msg);
	});
	it.each([
		['日付どうしの大小', 'day < "2001-01-01"', '1', 'x'],
		['years_between(日付, today())', 'years_between(day, today()) > 0', '1', 'x'],
		['数値の選択肢の大小', 'nsel >= 2', '1', 'x'],
		['data の数値の計算', 'sel.price * 2 > 1', 'sel.price', 'x'],
		['複数選択の data の合計', 'mul.w > 0', 'mul.w', 'x'],
		['count(複数選択)', 'count(mul) == 1', 'count(mul)', 'x'],
		['「? :」', '(yes ? 1 : 0) == 1', 'yes ? 2 : 0', '{{ yes ? "あり" : "なし" }}'],
		['テキストに contains', 'txt contains "ell"', '1', 'x'],
		['はい/いいえ の否定とパラメーター', '!yes || ::flag', '1', 'x'],
		['判定の文で文字と数値を分けて書く', 'true', '$v * 3', 'n={{ num }} 件 {{ yes }}'],
		['数値の計算どうしの比較', 'num == $v + 4', '1', 'x']
	])('%s はエラーにしない', (_, when, by, desc) => {
		expect(errs(when, by, desc)).toEqual([]);
	});
	it('判定の文で、はい/いいえ は「はい」「いいえ」と出す', () => {
		const s = parseSchema(base('true', '1', '{{ yes }}/{{ num > 9 }}')).schema!;
		const w = walk(s, {}, { num: 5, txt: 'a', yes: true, sel: 'a', nsel: 1, mul: [], day: '2000-01-01' }, Infinity);
		expect(outcomeText(s, {}, w, w.outcome?.description)).toBe('はい/いいえ');
	});
});

describe('黙って無視・誤判定される書き方を見つける(検証と実行の食い違い)', () => {
	const mk = (o: { q?: string; when?: string; top?: string; extra?: string }) => `
id: p
version: '1'
${o.top ?? ''}
nodes:
  - { id: s, type: start }
  - { id: yes, type: question, answer: boolean }
  - { id: num, type: question, answer: number }
  - { id: day, type: question, answer: date }
  - { id: sel, type: question, answer: select, options: [{ value: a, label: A }, { value: b, label: B }] }
  - { id: mul, type: question, answer: multi_select, options: [{ value: a, label: A, data: { tag: x, w: 1 } }, { value: b, label: B, data: { tag: y, w: 2 } }] }
${o.q ?? ''}
  - { id: m, type: match }
  - { id: r1, type: result, label: hit }
  - { id: r2, type: result, label: miss }
edges:
  - { from: s, to: yes }
  - { from: yes, to: num }
  - { from: num, to: day }
  - { from: day, to: sel }
  - { from: sel, to: mul }
  - { from: mul, to: m }
  - { from: m, to: r1, when: '${o.when ?? 'true'}' }
  - { from: m, to: r2, when: else }
${o.extra ?? ''}
`;
	const all = (o: Parameters<typeof mk>[0]) => parseSchema(mk(o)).problems.map((p) => `${p.level}:${p.message}`).join('\n');

	it('使えないキー(打ち間違い)は注意になり、近い名前を示す', () => {
		expect(all({ q: '  - { id: x, type: question, answer: text, requred: false }' })).toContain('warning:「x」: 「requred」というキーは使えないため、無視されます(「required」の打ち間違い');
		expect(all({ top: 'param:\n  a: { type: number, default: 1 }' })).toContain('「params」の打ち間違い');
		expect(all({ top: 'params:\n  a: { type: number, defualt: 1 }' })).toContain('「default」の打ち間違い');
		expect(all({ extra: '  - { from: m, to: r2, whn: "yes" }' })).toContain('「when」の打ち間違い');
		expect(all({ q: '  - { id: x, type: question, answer: select, options: [{ value: a, lable: A }] }' })).toContain('「label」の打ち間違い');
		// ほかの種類のノードのキー。短い名前には、見当違いの候補を出さない
		const other = all({ q: '  - { id: x, type: question, answer: text, by: 2 }' });
		expect(other).toContain('「by」というキーは使えない');
		expect(other).not.toContain('「id」の打ち間違い');
	});
	it('種類に合わない項目・値を知らせる', () => {
		expect(all({ q: '  - { id: x, type: question, answer: text, options: [a, b] }' })).toContain('options は select / multi_select');
		expect(all({ q: '  - { id: x, type: question, answer: text, required: "false" }' })).toContain('error:「x」の required は true か false');
		expect(all({ q: '  - { id: x, type: question, answer: select, options: [{ value: a, label: A }, { value: a, label: B }] }' })).toContain('error:「x」の選択肢の value「a」が重複');
		expect(all({ q: '  - { id: x, type: question, answer: text, label: "合計 {{ num }} 円" }' })).toContain('{{ }} が計算されるのは判定');
	});
	it('label に数字だけ書いても、文として読む', () => {
		const s = parseSchema(mk({ q: '  - { id: x, type: question, answer: text, label: 2026 }' })).schema!;
		expect(s.nodes.find((n) => n.id === 'x')!.label).toBe('2026');
	});
	it('式: 日付の形、複数選択の data、「? :」の枝、0 で割る', () => {
		expect(all({ when: 'day < "2001/01/01"' })).toContain('「day」は日付なので');
		expect(all({ when: 'day > "abc"' })).toContain('「day」は日付なので');
		expect(all({ when: 'years_between("2020-1-1", today()) > 0' })).toContain('years_between() の日付');
		expect(all({ when: 'mul.tag == "x"' })).toContain('複数選択の data なので、数値だけ');
		expect(all({ when: 'yes ? 1 : false' })).toContain('そのままでは条件になりません');
		expect(all({ when: '(yes ? "a" : 1) + 1 > 0' })).toContain('計算(+ - * /)に使えません');
		expect(all({ when: 'num / 0 > 1' })).toContain('0 で割っています');
	});
	it('正しい書き方は、これまで通り問題なし', () => {
		for (const when of [
			'day < "2001-01-01"',
			'day >= today()',
			'years_between(day, "2026-01-31") > 18',
			'mul.w > 1',
			'yes ? num > 1 : sel == "a"',
			'(yes ? 2 : 1) * num > 3',
			'num / 2 > 1'
		]) {
			expect(all({ when }), when).toBe('');
		}
	});
	it('回答の値: 設問の種類に合わない値は通さない', () => {
		const s = parseSchema(mk({})).schema!;
		const q = (id: string) => s.nodes.find((n) => n.id === id)!;
		expect(checkAnswer(q('sel'), 'zzz')).toContain('選択肢');
		expect(checkAnswer(q('mul'), ['a', 'zzz'])).toContain('選択肢');
		expect(checkAnswer(q('num'), 'abc')).toContain('数値');
		expect(checkAnswer(q('yes'), 'true')).toContain('はい');
		expect(checkAnswer(q('day'), '2020/1/1')).toContain('YYYY-MM-DD');
		for (const [id, v] of [['sel', 'a'], ['mul', ['a', 'b']], ['num', 0], ['yes', false], ['day', '2020-01-01']] as const) {
			expect(checkAnswer(q(id), v as Value), id).toBeNull();
		}
		// 一画面: スキーマを書き換えて選択肢から消えた古い回答では、判定まで進まない
		const ok = { yes: true, num: 5, day: '2000-01-02', sel: 'a', mul: ['a'] };
		expect(walkForm(s, {}, ok).outcome?.id).toBe('r1');
		const stale = walkForm(s, {}, { ...ok, sel: 'zzz' });
		expect(stale.outcome ?? null).toBeNull();
		expect(stale.pending).toEqual(['sel']);
	});
	it('テストケースYAML: 打ち間違えたキーや id で、何も確かめずに成功にしない', () => {
		const s = parseSchema(mk({})).schema!;
		const f = parseTests(`schema: p
tests:
  - name: t1
    answer: { yes: true }
    answers: { yes: true, num: 5, day: "2020-01-01", sel: a, mul: [a] }
    expect: { reslt: r2, asked: yes, not_asked: [nothing_here], interrupted_by: r1 }
`);
		const text = f.problems.join('\n');
		expect(text).toContain('「answer」というキーは使えない');
		expect(text).toContain('「result」の打ち間違い');
		expect(text).toContain('expect.asked は設問 id の配列');
		const r = runTest(s, f.tests[0]);
		expect(r.ok).toBe(false);
		const bad = r.checks.filter((c) => !c.ok).map((c) => c.label);
		expect(bad).toContain('期待の設問 nothing_here');
		expect(bad).toContain('期待の interrupted_by r1');
	});
	it('テストケースYAML: 回答の種類の違いは 1 回だけ知らせる', () => {
		const s = parseSchema(mk({})).schema!;
		const f = parseTests(`tests:\n  - name: t\n    answers: { yes: true, num: "5", day: "2020-01-01", sel: a, mul: [a] }\n`);
		const r = runTest(s, f.tests[0]);
		expect(r.checks.filter((c) => c.label === '回答 num')).toHaveLength(1);
	});
});

describe('ロジックの見直し(2026-12-22)', () => {
	const val = (src: string) => calc(parseExpr(src), scope({}));
	const load = (f: string) => readFileSync(new URL(`../templates/${f}`, import.meta.url), 'utf8');
	/** s → q → c(加算)→ m → 判定 */
	const mk = (o: { q?: string; by?: string; edges?: string[]; head?: string; nodes?: string; tail?: string; v?: number }) => `
id: t
version: '1'
${o.head ?? ''}
vars:
  v: { default: ${o.v ?? 0} }
nodes:
  - { id: s, type: start }
  - { id: q, type: question, ${o.q ?? 'answer: number'} }
  - { id: c, type: count, var: v, by: '${o.by ?? '1'}' }
  - { id: m, type: match }
  - { id: r, type: result, label: r }
${o.nodes ?? ''}
edges:
  - { from: s, to: q }
  - { from: q, to: c }
  - { from: c, to: m }
${(o.edges ?? ['else']).map((w) => `  - { from: m, to: r, when: '${w}' }`).join('\n')}
${o.tail ?? ''}
`;

	it('一画面から一問ずつへ切り替えても、必須の設問を飛ばして判定を出さない', () => {
		const s = parseSchema(load('car_insurance.yaml')).schema!;
		const params = Object.fromEntries(s.params.map((p) => [p.name, p.default]));
		const shown = walkForm(s, params, {}).answered.length;
		expect(shown).toBeGreaterThan(1);
		const w = walkStep(s, params, {}, shown);
		expect(w.outcome).toBeNull();
		expect(w.answered).toEqual([]);
		expect(w.current?.id).toBe(walkForm(s, params, {}).answered[0]);
	});
	it('一問ずつ: 任意の空の設問では止まらず、合わない回答では止まる', () => {
		const opt = parseSchema(mk({ q: 'answer: number, required: false' })).schema!;
		expect(walkStep(opt, {}, {}, 1).outcome?.id).toBe('r');
		const min = parseSchema(mk({ q: 'answer: number, min: 10' })).schema!;
		expect(walkStep(min, {}, { q: 5 }, 1).current?.id).toBe('q');
		expect(walkStep(min, {}, { q: 10 }, 1).outcome?.id).toBe('r');
	});
	it('小数の誤差で、切り上げ・切り捨て・四捨五入が 1 ずれない', () => {
		expect(val('ceil(100 * 1.1)')).toBe(110);
		expect(val('floor(1.15 * 100)')).toBe(115);
		expect(val('floor(0.29 * 100)')).toBe(29);
		expect(val('round(1.005, 2)')).toBe(1.01);
		expect(val('round(8.325, 2)')).toBe(8.33);
		expect(val('ceil(110.001)')).toBe(111);
		expect(val('floor(109.999)')).toBe(109);
		expect(val('round(1234, -2)')).toBe(1200);
	});
	it('判定の文: round の桁まで出し、-0 は出さない', () => {
		const t = (x: string) => fillTemplate(x, scope({}));
		expect(t('{{ round(3.14159, 2) }}')).toBe('3.14');
		expect(t('{{ round(1234.5, 1) }}')).toBe('1,234.5');
		expect(t('{{ 3.14159 }}')).toBe('3');
		expect(t('{{ 0 - 0.4 }}')).toBe('0');
	});
	it('実在しない日付は通さない', () => {
		expect(isDate('2028-02-29')).toBe(true);
		for (const d of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-1-1']) expect(isDate(d), d).toBe(false);
		expect(errors(mk({ q: "answer: date, min: '2026-13-99'" })).join()).toContain('実在する日付');
		expect(errors(mk({ q: 'answer: date', edges: ['q < "2026-02-31"', 'else'] })).join()).toContain('実在する日付');
		expect(parseTests('tests:\n  - { name: a, today: 2026-99-99 }').problems.join()).toContain('実在する日付');
	});
	it('任意の設問が未回答のとき、どの線にも当てはまらない分岐を知らせる', () => {
		const edges = ['q == "a"', 'q == "b"'];
		expect(warnings(mk({ q: 'answer: select, required: false, options: [a, b]', edges })).join()).toContain('未回答 のとき');
		expect(warnings(mk({ q: 'answer: select, options: [a, b]', edges }))).toEqual([]);
	});
	it('どの線にも当てはまらずに終わった分岐がわかる', () => {
		const s = parseSchema(mk({ edges: ['q < 20', 'q > 20'] })).schema!;
		expect(walkForm(s, {}, { q: 20 }).stuckAt).toBe('m');
		expect(walkForm(s, {}, { q: 21 }).stuckAt).toBeNull();
		const r = runTest(s, parseTests('tests:\n  - { name: a, answers: { q: 20 } }').tests[0]);
		expect(r.notes.join()).toContain('分岐「m」でどの線にも当てはまらず');
	});
	it('内訳: 0 から始まらない変数は、はじめの値を出して合計と合わせる', () => {
		const s = parseSchema(mk({ v: 1000, by: 'q' })).schema!;
		const [b] = breakdown(s, walk(s, {}, { q: 5 }, 9));
		expect(b.rows.map((r) => r.label)).toEqual(['はじめの値', 'c']);
		expect(b.rows.reduce((n, r) => n + r.delta, 0)).toBe(b.total);
	});
	it('テストの変数は、期待に書いた桁まで比べる', () => {
		const s = parseSchema(mk({ by: 'q' })).schema!;
		const ok = (q: number, v: number) => runTest(s, parseTests(`tests:\n  - { name: a, answers: { q: ${q} }, expect: { vars: { v: ${v} } } }`).tests[0]).ok;
		expect(ok(1.4, 1)).toBe(true);
		expect(ok(1.4, 1.4)).toBe(true);
		expect(ok(1.4, 0.9)).toBe(false);
		expect(ok(1.1 + 2.2, 3.3)).toBe(true);
	});
	it('today() を使うスキーマの回答をテストに足すと、回答した日に固定する', () => {
		const s = parseSchema(mk({ q: 'answer: date', edges: ['years_between(q, today()) >= 20', 'else'] })).schema!;
		const w = walk(s, {}, { q: '2008-01-01' }, 9, '2026-12-22');
		const text = appendTest('', s, 'x', {}, w, '2026-12-22');
		expect(parseTests(text).tests[0].today).toBe('2026-12-22');
		expect(runTest(s, parseTests(text).tests[0]).ok).toBe(true);
		const no = parseSchema(mk({})).schema!;
		expect(appendTest('', no, 'x', {}, walk(no, {}, { q: 1 }, 9))).not.toContain('today');
	});
	it('回答の途中でパラメーターを足す・型を変えると、既定値になる', () => {
		const s = parseSchema(mk({ head: 'params:\n  a: { type: number, default: 3 }\n  b: { type: text, default: x }\n  n: { type: number, default: 1 }' })).schema!;
		expect(currentParams(s, { a: 'old', old: 1, n: null })).toEqual({ a: 3, b: 'x', n: null });
		expect(currentParams(s, { a: 9, b: 'y', n: 2 })).toEqual({ a: 9, b: 'y', n: 2 });
	});
	it('constructor は id に使えない', () => {
		expect(errors(base('', '').replace(/id: \w+, type: start/, 'id: constructor, type: start')).join()).toContain('予約語');
	});
});

describe('未回答・割り込み・名前変更の扱い(2026-12-22)', () => {
	const at = (src: string, a: Record<string, Value> = {}) => calc(parseExpr(src), scope(a));

	it('未回答のせいで決まらない式は「なし」。否定や「? :」でも、どちらかに決めつけない', () => {
		for (const e of ['age > 20', '!(age > 20)', '!member', 'age > 20 ? 1 : 2', 'member ? 1 : 2']) expect(at(e), e).toBeNull();
		expect(at('!(age > 20)', { age: 20 })).toBe(true);
		expect(at('age > 20 ? 1 : 2', { age: 20 })).toBe(2);
		expect(at('!member', { member: false })).toBe(true);
	});
	it('&& と || は、片方だけで決まるなら決まる', () => {
		expect(at('member && age > 20', { age: 1 })).toBe(false);
		expect(at('age > 20 && member', { age: 1 })).toBe(false);
		expect(at('member || age > 20', { age: 30 })).toBe(true);
		expect(at('member && age > 20', { age: 30 })).toBeNull();
		expect(at('member || age > 20', { age: 1 })).toBeNull();
		expect(at('!(member && age > 20)', { age: 1 })).toBe(true);
	});
	it('何も選んでいない複数選択は「含まない」(count() が 0 になるのと同じ)', () => {
		expect(at('hobbies contains "music"')).toBe(false);
		expect(at('!(hobbies contains "music")')).toBe(true);
		expect(at('hobbies contains "music" ? 1 : 0')).toBe(0);
	});
	it('四捨五入は、負の数でも 0 から遠いほうへ', () => {
		expect([2.5, -2.5, -2.4, -0.4, 0].map((n) => roundTo(n))).toEqual([3, -3, -2, 0, 0]);
		expect(at('round(-1.005, 2)')).toBe(-1.01);
		expect(Object.is(roundTo(-0.4), 0)).toBe(true);
	});

	const flow = (when: string, head = '') => `
id: t
version: '1'
${head}
vars:
  v: { default: 1 }
nodes:
  - { id: s, type: start }
  - { id: q, type: question, answer: number, required: false, label: 台数 }
  - { id: c, type: count, var: v, by: 'q * 100', label: 台数ぶんの料金 }
  - { id: r, type: result, label: r }
  - { id: i, type: interrupt, when: '${when}' }
  - { id: ri, type: result, label: ri }
edges:
  - { from: s, to: q }
  - { from: q, to: c }
  - { from: c, to: r }
  - { from: i, to: ri }
`;
	it('割り込み: はじめから条件を満たすなら、最初の設問より前に起きる', () => {
		const s = parseSchema(flow('::region == "US"', 'params:\n  region: { type: text, default: JP }')).schema!;
		const us = walk(s, { region: 'US' }, {}, 0);
		expect([us.interruptedBy, us.outcome?.id, us.answered]).toEqual(['i', 'ri', []]);
		expect(walkForm(s, { region: 'US' }, {}).outcome?.id).toBe('ri');
		expect(walk(s, { region: 'JP' }, {}, 0).current?.id).toBe('q');
	});
	it('割り込み: 変数のはじめの値だけで必ず起きるものは注意にする', () => {
		expect(warnings(flow('$v >= 1')).join()).toContain('開始直後に必ず起きます');
		expect(warnings(flow('$v >= 2'))).toEqual([]);
	});
	it('未回答のせいで足されなかった加算がわかる', () => {
		const s = parseSchema(flow('$v >= 999')).schema!;
		expect(uncounted(s, walk(s, {}, {}, 9))).toEqual([{ node: 'c', label: '台数ぶんの料金', unanswered: ['台数'] }]);
		expect(uncounted(s, walk(s, {}, { q: 1 }, 9))).toEqual([]);
	});
	it('テンプレートのテストでは、計算できずに飛ばされる加算が無い', () => {
		for (const t of TEMPLATES) {
			const s = parseSchema(t.yaml).schema!;
			for (const c of parseTests(t.tests).tests) expect(uncounted(s, runTest(s, c).walk), `${t.id}: ${c.name}`).toEqual([]);
		}
	});
	it('名前を変えたら、テストケースYAMLの同じ名前も書き換える', () => {
		const src = `# メモ
schema: t
tests:
  - name: q のテスト
    params: { region: US }
    answers: { q: 1, w: q }
    expect: { result: r, interrupted_by: i, asked: [q, w], not_asked: [q] }
`;
		const node = renameInTests(src, { kind: 'node', from: 'q', to: 'cars' });
		expect(node).toContain('# メモ');
		const [t] = parseTests(node).tests;
		expect(t.name).toBe('q のテスト');
		expect(t.answers).toEqual({ cars: 1, w: 'q' });
		expect(t.expect).toMatchObject({ asked: ['cars', 'w'], not_asked: ['cars'] });
		expect(parseTests(renameInTests(src, { kind: 'node', from: 'r', to: 'done' })).tests[0].expect.result).toBe('done');
		expect(parseTests(renameInTests(src, { kind: 'param', from: 'region', to: 'area' })).tests[0].params).toEqual({ area: 'US' });
		expect(parseTests(renameInTests(src, { kind: 'graph', from: 't', to: 'u' })).schemaId).toBe('u');
		// 関係のない名前なら、書式も含めてそのまま
		expect(renameInTests(src, { kind: 'node', from: 'none', to: 'x' })).toBe(src);
	});
});
