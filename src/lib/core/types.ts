export type AnswerType = 'text' | 'number' | 'boolean' | 'select' | 'multi_select' | 'date';
export type ParamType = 'text' | 'number' | 'boolean';
export type NodeType = 'start' | 'question' | 'match' | 'merge' | 'count' | 'interrupt' | 'result';

export type Scalar = string | number | boolean;
/** 回答・パラメーターの値。null は未回答。 */
export type Value = Scalar | Scalar[] | null;

export interface Option {
	value: string | number;
	label: string;
	/** 選択肢の横の「?」にマウスを乗せると出る解説 */
	help?: string;
	/** 式から `設問id.データ名` で読める値(料金表など) */
	data?: Record<string, Scalar>;
}

export interface ParamDef {
	name: string;
	type: ParamType;
	label?: string;
	default: Scalar | null;
}

/** グラフのプライベート変数。回答者は変えられず、count ノードで増える */
export interface VarDef {
	name: string;
	label?: string;
	default: number;
}

export interface NodeDef {
	id: string;
	type: NodeType;
	label?: string;
	/** 補足説明。question では質問の下に、result では判定の説明として出す */
	description?: string;
	/** question のみ。質問文の横の「?」にマウスを乗せると出る解説 */
	help?: string;
	/** question のみ */
	answer?: AnswerType;
	/** select / multi_select のみ */
	options?: Option[];
	/** question のみ。省略時 true */
	required: boolean;
	/** count のみ。増やす変数と増やす量(省略時 1) */
	var?: string;
	by?: number;
	/** count のみ。by を式で書いたときの原文とそのパース結果。数値にならなければ増やさない */
	byText?: string;
	byExpr?: import('./expr').Expr;
	/** count のみ。true なら set(式の値を変数に入れる)、そうでなければ by(式の値を足す) */
	assign?: boolean;
	/** question のみ。入力のチェック。min / max は number と date、pattern(正規表現・全体一致)は text */
	min?: number | string;
	max?: number | string;
	pattern?: string;
	/** interrupt のみ。割り込む条件(原文)とそのパース結果 */
	when?: string;
	expr?: import('./expr').Expr;
	pos?: [number, number];
}

export interface EdgeDef {
	/** YAML の edges 配列での位置。match の枝はこの順に評価する */
	index: number;
	from: string;
	to: string;
	/** match から出る枝の条件式(原文)。else のときは 'else' */
	when?: string;
	isElse: boolean;
	/** when をパースした結果。構文エラーのときは undefined */
	expr?: import('./expr').Expr;
}

export interface Schema {
	id: string;
	version: string;
	title?: string;
	strict: boolean;
	params: ParamDef[];
	vars: VarDef[];
	nodes: NodeDef[];
	edges: EdgeDef[];
}

export interface Problem {
	level: 'error' | 'warning';
	message: string;
	node?: string;
	edge?: number;
}
