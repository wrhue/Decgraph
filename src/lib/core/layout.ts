import dagre from '@dagrejs/dagre';
import { outEdges } from './schema';
import type { NodeDef, Schema } from './types';

export const NODE_W = 210;
export const NODE_H = 62;
/** match の出力ソケット1つあたりの幅 */
export const SOCKET_W = 76;

/** 質問ノードは大事なので少し広く、質問文を2行まで出す */
export const QUESTION_W = 270;
/** 質問文1行ぶんの高さ(12px × 行の高さ 1.35) */
export const LINE_H = 16;
/** 質問ノードの文字が使える幅(余白 24・アイコン 30・間 10・枠 2 を引いた残り) */
const QUESTION_TEXT_W = QUESTION_W - 66;

/**
 * 12px の文字で何行になるかの見積もり(最大 max 行)。
 * 和文は1文字 12px、半角は約 7px とし、折り返しの誤差ぶん少し狭く見積もる。
 */
export function textLines(text: string, width: number, max = 2): number {
	let w = 0;
	for (const ch of text) w += /[\u0000-\u00ff\uff61-\uff9f]/.test(ch) ? 7 : 12;
	return Math.min(max, Math.max(1, Math.ceil(w / (width * 0.94))));
}

/** 合流の入力ソケット1つあたりの幅 */
export const INPUT_W = 40;

/** ノードの大きさ。match は分岐の数だけ、merge は入力の数だけ横に広がる */
export function nodeSize(schema: Schema, node: NodeDef): { w: number; h: number } {
	if (node.type === 'merge') {
		const n = Math.max(1, schema.edges.filter((e) => e.to === node.id).length);
		return { w: Math.max(120, n * INPUT_W + 36), h: 42 };
	}
	if (node.type === 'count') return { w: 170, h: 44 };
	if (node.type === 'interrupt') return { w: 230, h: 74 };
	if (node.type === 'question') {
		const lines = node.label ? textLines(node.label, QUESTION_TEXT_W) : 1;
		return { w: QUESTION_W, h: NODE_H + (lines - 1) * LINE_H };
	}
	if (node.type !== 'match') return { w: NODE_W, h: NODE_H };
	const n = Math.max(1, outEdges(schema, node.id).length);
	return { w: Math.max(150, n * SOCKET_W + 24), h: 60 };
}

/** ノードの左上座標。pos があればそれを使い、無いノードは上→下の自動レイアウトで置く */
export function layout(schema: Schema): Record<string, { x: number; y: number }> {
	const g = new dagre.graphlib.Graph();
	g.setGraph({ rankdir: 'TB', nodesep: 44, ranksep: 64 });
	g.setDefaultEdgeLabel(() => ({}));
	for (const n of schema.nodes) {
		const { w, h } = nodeSize(schema, n);
		g.setNode(n.id, { width: w, height: h });
	}
	for (const e of schema.edges) g.setEdge(e.from, e.to);
	dagre.layout(g);

	const out: Record<string, { x: number; y: number }> = {};
	for (const n of schema.nodes) {
		if (n.pos) {
			out[n.id] = { x: n.pos[0], y: n.pos[1] };
		} else {
			const p = g.node(n.id);
			const { w, h } = nodeSize(schema, n);
			out[n.id] = { x: Math.round(p.x - w / 2), y: Math.round(p.y - h / 2) };
		}
	}
	return out;
}
