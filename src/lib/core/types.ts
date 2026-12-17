export type AnswerType = 'text' | 'number' | 'boolean' | 'select' | 'multi_select' | 'date';
export type ParamType = 'text' | 'number' | 'boolean';
export type NodeType = 'start' | 'question' | 'match' | 'merge' | 'result';

export type Scalar = string | number | boolean;
/** 回答・パラメーターの値。null は未回答。 */
export type Value = Scalar | Scalar[] | null;

export interface Option {
	value: string | number;
	label: string;
}

export interface ParamDef {
	name: string;
	type: ParamType;
	label?: string;
	default: Scalar | null;
}

export interface NodeDef {
	id: string;
	type: NodeType;
	label?: string;
	/** 補足説明。question では質問の下に、result では判定の説明として出す */
	description?: string;
	/** question のみ */
	answer?: AnswerType;
	/** select / multi_select のみ */
	options?: Option[];
	/** question のみ。省略時 true */
	required: boolean;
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
	nodes: NodeDef[];
	edges: EdgeDef[];
}

export interface Problem {
	level: 'error' | 'warning';
	message: string;
	node?: string;
	edge?: number;
}
