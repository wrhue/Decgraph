// 条件式・計算式。比較・論理演算・四則演算・「? :」・括弧だけの小さな言語。
// match の条件のほか、加算ノードの by と、判定の文中の {{ }} でも使う。
//
//   cond    := or ('?' cond ':' cond)?
//   or      := and ('||' and)*
//   and     := not ('&&' not)*
//   not     := '!' not | cmp
//   cmp     := sum (('==' | '!=' | '>' | '>=' | '<' | '<=' | 'contains') sum)?
//   sum     := term (('+' | '-') term)*
//   term    := unary (('*' | '/') unary)*
//   unary   := '-' unary | primary
//   primary := 数値 | 文字列 | true | false | 参照 | 関数名 '(' cond (',' cond)* ')' | '(' cond ')'
//   参照    := uid | uid '.' データ名 | '::' name | graphid '::' name | '$' 変数名
//
// `uid.データ名` は、選んだ選択肢の data の値(複数選択なら、選んだものの合計)。

import type { Scalar, Value } from './types';

export type CmpOp = '==' | '!=' | '>' | '>=' | '<' | '<=' | 'contains';
export type ArithOp = '+' | '-' | '*' | '/';
export const CMP_OPS: CmpOp[] = ['==', '!=', '>', '>=', '<', '<=', 'contains'];

export type Expr =
	| { k: 'lit'; value: Scalar }
	/** 接頭辞なしの名前。ノードの回答、無ければパラメーター。prop があれば、選んだ選択肢の data の値 */
	| { k: 'ref'; name: string; prop?: string }
	| { k: 'call'; fn: string; args: Expr[] }
	/** `::name` または `graphid::name` */
	| { k: 'param'; graph: string | null; name: string }
	/** `$name`。グラフのプライベート変数(vars) */
	| { k: 'var'; name: string }
	| { k: 'not'; e: Expr }
	| { k: 'logic'; op: '&&' | '||'; l: Expr; r: Expr }
	| { k: 'cmp'; op: CmpOp; l: Expr; r: Expr }
	/** 四則演算。数値どうしのときだけ値になり、それ以外(未回答を含む)は null */
	| { k: 'arith'; op: ArithOp; l: Expr; r: Expr }
	/** c ? a : b */
	| { k: 'cond'; c: Expr; a: Expr; b: Expr };

export type Ref =
	| { kind: 'bare'; name: string; prop?: string }
	| { kind: 'param'; graph: string | null; name: string }
	| { kind: 'var'; name: string };

export class ExprError extends Error {}

type Tok =
	| { t: 'num'; v: number }
	| { t: 'str'; v: string }
	| { t: 'id'; v: string }
	| { t: 'var'; v: string }
	/** `uid.データ名` の「.データ名」 */
	| { t: 'prop'; v: string }
	| { t: 'op'; v: string };

const OPS = ['::', '==', '!=', '>=', '<=', '&&', '||', '>', '<', '!', '(', ')', '+', '-', '*', '/', '?', ':', ','];

/** 関数と、引数の数(最小・最大) */
export const FUNCTIONS: Record<string, [number, number]> = {
	round: [1, 2],
	floor: [1, 1],
	ceil: [1, 1],
	abs: [1, 1],
	min: [1, Infinity],
	max: [1, Infinity],
	count: [1, 1],
	years_between: [2, 2],
	today: [0, 0]
};
const WORD_HINTS: Record<string, string> = { and: '&&', or: '||', not: '!' };

function tokenize(src: string): Tok[] {
	const toks: Tok[] = [];
	let i = 0;
	while (i < src.length) {
		const c = src[i];
		if (/\s/.test(c)) {
			i++;
			continue;
		}
		// 負の数は単項の「-」として読む(「grade -6」を「grade」と「-6」に分けないため)
		const num = /^\d+(\.\d+)?/.exec(src.slice(i));
		if (num) {
			toks.push({ t: 'num', v: Number(num[0]) });
			i += num[0].length;
			continue;
		}
		if (c === '"' || c === "'") {
			let j = i + 1;
			let s = '';
			while (j < src.length && src[j] !== c) {
				if (src[j] === '\\' && j + 1 < src.length) j++;
				s += src[j];
				j++;
			}
			if (j >= src.length) throw new ExprError(`文字列が閉じられていません(${i + 1}文字目)`);
			toks.push({ t: 'str', v: s });
			i = j + 1;
			continue;
		}
		if (c === '$') {
			const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i + 1));
			if (!name) throw new ExprError(`「$」の後に変数名が必要です(${i + 1}文字目)`);
			toks.push({ t: 'var', v: name[0] });
			i += 1 + name[0].length;
			continue;
		}
		const op = OPS.find((o) => src.startsWith(o, i));
		if (op) {
			toks.push({ t: 'op', v: op });
			i += op.length;
			continue;
		}
		const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
		if (id) {
			toks.push({ t: 'id', v: id[0] });
			i += id[0].length;
			continue;
		}
		if (c === '.' && toks.at(-1)?.t === 'id') {
			const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i + 1));
			if (!name) throw new ExprError(`「.」の後にデータ名が必要です(${i + 1}文字目)`);
			toks.push({ t: 'prop', v: name[0] });
			i += 1 + name[0].length;
			continue;
		}
		if (c === '=') throw new ExprError(`「=」は使えません。等しいかの比較は「==」です(${i + 1}文字目)`);
		throw new ExprError(`使えない文字「${c}」があります(${i + 1}文字目)`);
	}
	return toks;
}

export function parseExpr(src: string): Expr {
	const toks = tokenize(src);
	let p = 0;
	const peek = () => toks[p] as Tok | undefined;
	const isOp = (v: string) => peek()?.t === 'op' && peek()?.v === v;
	const show = (t: Tok | undefined) => (t ? `「${t.v}」` : '式の終わり');

	function cond(): Expr {
		const c = or();
		if (!isOp('?')) return c;
		p++;
		const a = cond();
		if (!isOp(':')) throw new ExprError(`「? :」の「:」が必要ですが ${show(peek())} があります`);
		p++;
		return { k: 'cond', c, a, b: cond() };
	}
	function or(): Expr {
		let l = and();
		while (isOp('||')) {
			p++;
			l = { k: 'logic', op: '||', l, r: and() };
		}
		return l;
	}
	function and(): Expr {
		let l = not();
		while (isOp('&&')) {
			p++;
			l = { k: 'logic', op: '&&', l, r: not() };
		}
		return l;
	}
	function not(): Expr {
		if (isOp('!')) {
			p++;
			return { k: 'not', e: not() };
		}
		return cmp();
	}
	function cmp(): Expr {
		const l = sum();
		const t = peek();
		const op =
			t?.t === 'op' && (CMP_OPS as string[]).includes(t.v)
				? (t.v as CmpOp)
				: t?.t === 'id' && t.v === 'contains'
					? 'contains'
					: null;
		if (!op) return l;
		p++;
		return { k: 'cmp', op, l, r: sum() };
	}
	function sum(): Expr {
		let l = term();
		while (isOp('+') || isOp('-')) {
			const op = peek()!.v as ArithOp;
			p++;
			l = { k: 'arith', op, l, r: term() };
		}
		return l;
	}
	function term(): Expr {
		let l = unary();
		while (isOp('*') || isOp('/')) {
			const op = peek()!.v as ArithOp;
			p++;
			l = { k: 'arith', op, l, r: unary() };
		}
		return l;
	}
	function unary(): Expr {
		if (!isOp('-')) return primary();
		p++;
		const e = unary();
		return e.k === 'lit' && typeof e.value === 'number'
			? { k: 'lit', value: -e.value }
			: { k: 'arith', op: '-', l: { k: 'lit', value: 0 }, r: e };
	}
	function primary(): Expr {
		const t = peek();
		if (!t) throw new ExprError('式が途中で終わっています');
		p++;
		if (t.t === 'num' || t.t === 'str') return { k: 'lit', value: t.v };
		if (t.t === 'var') return { k: 'var', name: t.v };
		if (t.t === 'op' && t.v === '(') {
			const e = cond();
			if (!isOp(')')) throw new ExprError(`「)」が必要ですが ${show(peek())} があります`);
			p++;
			return e;
		}
		if (t.t === 'op' && t.v === '::') return { k: 'param', graph: null, name: ident() };
		if (t.t === 'id') {
			if (t.v === 'true') return { k: 'lit', value: true };
			if (t.v === 'false') return { k: 'lit', value: false };
			if (WORD_HINTS[t.v]) {
				throw new ExprError(`「${t.v}」は使えません。「${WORD_HINTS[t.v]}」と書いてください`);
			}
			if (isOp('::')) {
				p++;
				return { k: 'param', graph: t.v, name: ident() };
			}
			if (isOp('(')) return call(t.v);
			const prop = peek();
			if (prop?.t === 'prop') {
				p++;
				return { k: 'ref', name: t.v, prop: prop.v };
			}
			return { k: 'ref', name: t.v };
		}
		throw new ExprError(`${show(t)} の位置に値がありません`);
	}
	function call(fn: string): Expr {
		const arity = FUNCTIONS[fn];
		if (!arity) {
			throw new ExprError(`「${fn}」という関数はありません(使える関数: ${Object.keys(FUNCTIONS).join(', ')})`);
		}
		p++;
		const args: Expr[] = [];
		if (!isOp(')')) {
			args.push(cond());
			while (isOp(',')) {
				p++;
				args.push(cond());
			}
		}
		if (!isOp(')')) throw new ExprError(`${fn}( の「)」が必要ですが ${show(peek())} があります`);
		p++;
		if (args.length < arity[0] || args.length > arity[1]) {
			const want = arity[0] === arity[1] ? `${arity[0]} 個` : arity[1] === Infinity ? `${arity[0]} 個以上` : `${arity[0]}〜${arity[1]} 個`;
			throw new ExprError(`${fn}() の引数は ${want}です`);
		}
		return { k: 'call', fn, args };
	}
	function ident(): string {
		const t = peek();
		if (t?.t !== 'id') throw new ExprError(`「::」の後にパラメーター名が必要です`);
		p++;
		return t.v;
	}

	const e = cond();
	if (p < toks.length) {
		const t = toks[p];
		if (t.t === 'id' && WORD_HINTS[t.v]) {
			throw new ExprError(`「${t.v}」は使えません。「${WORD_HINTS[t.v]}」と書いてください`);
		}
		throw new ExprError(`${show(t)} が余分です`);
	}
	return e;
}

export function collectRefs(e: Expr, out: Ref[] = []): Ref[] {
	switch (e.k) {
		case 'ref':
			out.push({ kind: 'bare', name: e.name, ...(e.prop && { prop: e.prop }) });
			break;
		case 'call':
			for (const a of e.args) collectRefs(a, out);
			break;
		case 'param':
			out.push({ kind: 'param', graph: e.graph, name: e.name });
			break;
		case 'var':
			out.push({ kind: 'var', name: e.name });
			break;
		case 'not':
			collectRefs(e.e, out);
			break;
		case 'logic':
		case 'cmp':
		case 'arith':
			collectRefs(e.l, out);
			collectRefs(e.r, out);
			break;
		case 'cond':
			collectRefs(e.c, out);
			collectRefs(e.a, out);
			collectRefs(e.b, out);
			break;
	}
	return out;
}

/** 文中の {{ 式 }} */
const TEMPLATE = /\{\{(.+?)\}\}/g;

/** 文中の {{ 式 }} をすべて読む。読めない式は error に入れる */
export function templateExprs(text: string): { src: string; expr?: Expr; error?: string }[] {
	return [...text.matchAll(TEMPLATE)].map((m) => {
		try {
			return { src: m[1].trim(), expr: parseExpr(m[1]) };
		} catch (ex) {
			if (!(ex instanceof ExprError)) throw ex;
			return { src: m[1].trim(), error: ex.message };
		}
	});
}

/** 文中の {{ 式 }} を計算した値に置き換える。数値は四捨五入して 3 桁ごとに区切る(`round(x, 2)` と書けば、その桁まで出す) */
export function fillTemplate(text: string, s: Scope): string {
	return text.replace(TEMPLATE, (_, src: string) => {
		let v: Value;
		let digits = 0;
		try {
			const e = parseExpr(src);
			v = calc(e, s);
			const d = e.k === 'call' && e.fn === 'round' && e.args[1] ? calc(e.args[1], s) : 0;
			if (typeof d === 'number') digits = Math.min(Math.max(Math.trunc(d), 0), 15);
		} catch {
			return '?';
		}
		if (typeof v === 'number') return roundTo(v, digits).toLocaleString('ja-JP', { maximumFractionDigits: digits });
		if (v === null) return '—';
		// はい/いいえ は回答画面と同じ言葉で出す
		if (typeof v === 'boolean') return v ? 'はい' : 'いいえ';
		return Array.isArray(v) ? v.join('、') : String(v);
	});
}

/** 文中の {{ 式 }} の中だけ参照を書き換える */
export const rewriteTemplateRefs = (text: string, rename: (ref: Ref) => string | null) =>
	text.replace(TEMPLATE, (_, src: string) => `{{${rewriteRefs(src, rename)}}}`);

/**
 * 条件式の中の参照だけを書き換える(文字列リテラルの中は触らない)。
 * rename が null を返した参照はそのまま残す。
 */
export function rewriteRefs(src: string, rename: (ref: Ref) => string | null): string {
	let out = '';
	let i = 0;
	const identAt = (at: number) => /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(at))?.[0] ?? null;
	while (i < src.length) {
		const c = src[i];
		if (c === '"' || c === "'") {
			let j = i + 1;
			while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
			out += src.slice(i, j + 1);
			i = j + 1;
			continue;
		}
		// $変数 はノードやパラメーターの名前変更の対象にしない
		if (c === '$') {
			const name = identAt(i + 1) ?? '';
			out += `$${name}`;
			i += 1 + name.length;
			continue;
		}
		if (src.startsWith('::', i)) {
			const name = identAt(i + 2);
			if (name) {
				out += rename({ kind: 'param', graph: null, name }) ?? `::${name}`;
				i += 2 + name.length;
				continue;
			}
		}
		const prev = i > 0 ? src[i - 1] : '';
		const id = /[A-Za-z0-9_.]/.test(prev) ? null : identAt(i);
		// 関数名(直後が「(」)は参照ではないので、そのまま残す
		if (id && /^\s*\(/.test(src.slice(i + id.length))) {
			out += id;
			i += id.length;
			continue;
		}
		if (id) {
			const name = src.startsWith('::', i + id.length) ? identAt(i + id.length + 2) : null;
			if (name) {
				const orig = `${id}::${name}`;
				out += rename({ kind: 'param', graph: id, name }) ?? orig;
				i += orig.length;
			} else {
				out += rename({ kind: 'bare', name: id }) ?? id;
				i += id.length;
			}
			continue;
		}
		out += c;
		i++;
	}
	return out;
}

export interface Scope {
	/** 今回の経路で通った設問の回答 */
	answers: Record<string, Value>;
	params: Record<string, Value>;
	/** スキーマ内の全ノードid。接頭辞なしの名前がノードかパラメーターかの判定に使う */
	nodeIds: ReadonlySet<string>;
	/** グラフのプライベート変数の現在値 */
	vars?: Record<string, number>;
	/** 選択肢の data。設問id → 選択肢の value(文字列にしたもの) → データ名 → 値 */
	options?: Record<string, Record<string, Record<string, Scalar>>>;
	/** today() の返す日付(YYYY-MM-DD)。省略時は実際の今日。テストで日付を固定するのに使う */
	today?: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** YYYY-MM-DD の形で、実在する日付か(2026-02-30 は違う) */
export function isDate(v: unknown): v is string {
	const m = typeof v === 'string' ? DATE_RE.exec(v) : null;
	if (!m) return false;
	const [y, mo, d] = m.slice(1).map(Number);
	const t = new Date(Date.UTC(2000, mo - 1, d));
	// 年は 0〜99 も書かれた通りに扱う
	t.setUTCFullYear(y, mo - 1, d);
	return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** この端末の今日(YYYY-MM-DD) */
export function localToday(): string {
	const d = new Date();
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 式が関数 fn を使っているか */
export function callsFn(e: Expr, fn: string): boolean {
	switch (e.k) {
		case 'call':
			return e.fn === fn || e.args.some((a) => callsFn(a, fn));
		case 'not':
			return callsFn(e.e, fn);
		case 'logic':
		case 'cmp':
		case 'arith':
			return callsFn(e.l, fn) || callsFn(e.r, fn);
		case 'cond':
			return callsFn(e.c, fn) || callsFn(e.a, fn) || callsFn(e.b, fn);
	}
	return false;
}

/**
 * 小数の誤差(100 * 1.1 = 110.00000000000001 など)を落とす。
 * そのまま切り上げ・切り捨てると 1 ずれるので、丸める前に通す
 */
const tidy = (n: number) => Number(n.toPrecision(15));
/** 小数点以下 digits 桁に四捨五入する。負の数は Excel と同じく 0 から遠いほうへ(-2.5 → -3)。-0 は 0 にする */
export function roundTo(n: number, digits = 0): number {
	const k = 10 ** digits;
	return (Math.sign(n) * Math.round(tidy(Math.abs(n) * k))) / k + 0;
}

function callFn(fn: string, a: Value[], s: Scope): Value {
	const nums = a.every((x) => typeof x === 'number') ? (a as number[]) : null;
	switch (fn) {
		case 'round':
			return nums && roundTo(nums[0], nums[1]);
		case 'floor':
			return nums && Math.floor(tidy(nums[0]));
		case 'ceil':
			return nums && Math.ceil(tidy(nums[0])) + 0;
		case 'abs':
			return nums && Math.abs(nums[0]);
		case 'min':
			return nums && Math.min(...nums);
		case 'max':
			return nums && Math.max(...nums);
		case 'count':
			// 複数選択で選んだ数。未回答は 0
			return Array.isArray(a[0]) ? a[0].length : a[0] === null ? 0 : null;
		case 'today':
			return s.today ?? localToday();
		case 'years_between': {
			// from から to までの満年数(誕生日から今日までなら年齢)
			if (!isDate(a[0]) || !isDate(a[1])) return null;
			const [fy, fm, fd] = a[0].split('-').map(Number);
			const [ty, tm, td] = a[1].split('-').map(Number);
			return ty - fy - (tm < fm || (tm === fm && td < fd) ? 1 : 0);
		}
	}
	return null;
}

/** 選んだ選択肢の data の値。複数選択なら、選んだものの合計 */
function optionValue(e: { name: string; prop?: string }, s: Scope): Value {
	const answer = s.answers[e.name] ?? null;
	const table = s.options?.[e.name];
	if (answer === null || !table || !e.prop) return null;
	const one = (v: Scalar) => table[String(v)]?.[e.prop!] ?? null;
	if (!Array.isArray(answer)) return one(answer);
	let sum = 0;
	for (const v of answer) {
		const x = one(v);
		if (typeof x !== 'number') return null;
		sum += x;
	}
	return sum;
}

/** 式の値を求める。条件(比較・論理)は true / false、未回答のせいで決まらなければ null になる */
export function calc(e: Expr, s: Scope): Value {
	switch (e.k) {
		case 'lit':
			return e.value;
		case 'ref':
			if (e.prop) return optionValue(e, s);
			return (s.nodeIds.has(e.name) ? s.answers[e.name] : s.params[e.name]) ?? null;
		case 'call':
			return callFn(e.fn, e.args.map((a) => calc(a, s)), s);
		case 'param':
			return s.params[e.name] ?? null;
		case 'var':
			return s.vars?.[e.name] ?? null;
		case 'arith': {
			const l = calc(e.l, s);
			const r = calc(e.r, s);
			if (typeof l !== 'number' || typeof r !== 'number') return null;
			if (e.op === '/') return r === 0 ? null : l / r;
			return e.op === '+' ? l + r : e.op === '-' ? l - r : l * r;
		}
		case 'cond': {
			// 条件が決まらないなら、どちらの値も選ばない
			const c = calc(e.c, s);
			return c === null ? null : calc(c === true ? e.a : e.b, s);
		}
		case 'not': {
			const v = calc(e.e, s);
			return v === null ? null : v !== true;
		}
		case 'logic': {
			// 片方だけで決まる(偽 && ?、真 || ?)なら、もう片方が未回答でも決まる
			const decides = e.op === '||';
			const l = calc(e.l, s);
			if (l === decides) return decides;
			const r = calc(e.r, s);
			if (r === decides) return decides;
			return l === null || r === null ? null : !decides;
		}
		case 'cmp':
			return compare(e.op, calc(e.l, s), calc(e.r, s));
	}
}

function compare(op: CmpOp, l: Value, r: Value): boolean | null {
	// 何も選んでいない複数選択は「含まない」(count() が 0 になるのと同じ)
	if (op === 'contains' && l === null) return false;
	// 未回答(null)を含む比較は、!= も含めて決まらない。条件としては当てはまらない扱いになる
	if (l === null || r === null) return null;
	if (op === 'contains') {
		if (Array.isArray(l)) return !Array.isArray(r) && l.includes(r);
		return typeof l === 'string' && typeof r === 'string' && l.includes(r);
	}
	if (Array.isArray(l) || Array.isArray(r)) return false;
	if (op === '==') return l === r;
	if (op === '!=') return l !== r;
	const comparable =
		(typeof l === 'number' && typeof r === 'number') ||
		(typeof l === 'string' && typeof r === 'string');
	if (!comparable) return false;
	if (op === '>') return l > r;
	if (op === '>=') return l >= r;
	if (op === '<') return l < r;
	return l <= r;
}

/** 条件式を評価する。真になるのは結果が true のときだけ(未回答で決まらないもの・文字列・数値は真にならない)。 */
export const evaluate = (e: Expr, s: Scope): boolean => calc(e, s) === true;
