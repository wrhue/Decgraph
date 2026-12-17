import dagre from '@dagrejs/dagre';
import type { Schema } from './types';

export const NODE_W = 200;
export const NODE_H = 58;

/** ノードの左上座標。pos があればそれを使い、無いノードは上→下の自動レイアウトで置く */
export function layout(schema: Schema): Record<string, { x: number; y: number }> {
	const g = new dagre.graphlib.Graph();
	g.setGraph({ rankdir: 'TB', nodesep: 50, ranksep: 50 });
	g.setDefaultEdgeLabel(() => ({}));
	for (const n of schema.nodes) g.setNode(n.id, { width: NODE_W, height: NODE_H });
	for (const e of schema.edges) g.setEdge(e.from, e.to);
	dagre.layout(g);

	const out: Record<string, { x: number; y: number }> = {};
	for (const n of schema.nodes) {
		if (n.pos) {
			out[n.id] = { x: n.pos[0], y: n.pos[1] };
		} else {
			const p = g.node(n.id);
			out[n.id] = { x: Math.round(p.x - NODE_W / 2), y: Math.round(p.y - NODE_H / 2) };
		}
	}
	return out;
}
