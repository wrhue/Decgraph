import dagre from '@dagrejs/dagre';
import { outEdges } from './schema';
import type { NodeDef, Schema } from './types';

export const NODE_W = 210;
export const NODE_H = 62;
/** match の出力ソケット1つあたりの幅 */
export const SOCKET_W = 76;

/** ノードの大きさ。match は分岐の数だけ横に広がる */
export function nodeSize(schema: Schema, node: NodeDef): { w: number; h: number } {
	if (node.type !== 'match') return { w: NODE_W, h: NODE_H };
	const n = Math.max(1, outEdges(schema, node.id).length);
	return { w: Math.max(NODE_W, n * SOCKET_W + 24), h: 70 };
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
