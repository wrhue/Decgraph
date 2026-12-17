<script lang="ts">
	import { Background, BackgroundVariant, Controls, SvelteFlow, type Edge } from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import { layout, nodeSize } from '#lib/core/layout.ts';
	import type { WalkResult } from '#lib/core/play.ts';
	import { outEdges } from '#lib/core/schema.ts';
	import type { Problem, Schema } from '#lib/core/types.ts';
	import FlowNode, { type FlowNodeType } from './FlowNode.svelte';
	import MatchInspector from './MatchInspector.svelte';

	let {
		schema,
		problems,
		result,
		onmove,
		onwhen
	}: {
		schema: Schema;
		problems: Problem[];
		/** 再生中の経路。再生していなければ null */
		result: WalkResult | null;
		/** ノードをドラッグし終えたとき */
		onmove: (moved: { id: string; pos: [number, number] }[]) => void;
		/** 条件ビルダーで when を書き換えたとき */
		onwhen: (edgeIndex: number, when: string) => void;
	} = $props();

	const nodeTypes = { dg: FlowNode };
	let selected = $state<string | null>(null);
	const selectedMatch = $derived(
		schema.nodes.find((n) => n.id === selected && n.type === 'match') ?? null
	);

	const positions = $derived(layout(schema));
	// ノードの顔ぶれか分岐の数が変わったら作り直して全体を画面に収める
	const structureKey = $derived(
		schema.nodes
			.map((n) => `${n.id}:${outEdges(schema, n.id).length}:${schema.edges.filter((e) => e.to === n.id).length}`)
			.join(',')
	);

	let nodes = $state.raw<FlowNodeType[]>([]);
	let edges = $state.raw<Edge[]>([]);

	/**
	 * 合流に入る線を、出どころのノードの横位置順に並べる(左のソケットに左からの線)。
	 * 合流の入力順には意味がないので、交差が減るように並べ替えてよい。
	 */
	const mergeInputs = $derived.by(() => {
		const center = (id: string) => {
			const n = schema.nodes.find((x) => x.id === id);
			return (positions[id]?.x ?? 0) + (n ? nodeSize(schema, n).w / 2 : 0);
		};
		const out = new Map<string, number[]>();
		for (const n of schema.nodes) {
			if (n.type !== 'merge') continue;
			const ins = schema.edges.filter((e) => e.to === n.id);
			out.set(
				n.id,
				[...ins].sort((a, b) => center(a.from) - center(b.from) || a.index - b.index).map((e) => e.index)
			);
		}
		return out;
	});

	$effect(() => {
		const visited = new Set(result?.visited);
		const taken = new Set(result?.takenEdges);
		const level = (id: string) =>
			problems.some((p) => p.node === id && p.level === 'error')
				? 'error'
				: problems.some((p) => p.node === id)
					? 'warning'
					: null;

		nodes = schema.nodes.map((node) => {
			const { w, h } = nodeSize(schema, node);
			const outs = node.type === 'match' ? outEdges(schema, node.id) : [];
			return {
				id: node.id,
				type: 'dg',
				position: positions[node.id],
				selected: node.id === selected,
				deletable: false,
				width: w,
				height: h,
				data: {
					node,
					state:
						result?.current?.id === node.id ? 'current' : visited.has(node.id) ? 'visited' : 'idle',
					problem: level(node.id),
					width: w,
					height: h,
					inputs: (mergeInputs.get(node.id) ?? []).map((i) => ({ taken: taken.has(i) })),
					branches: outs.map((e, i) => ({
						name: e.isElse ? 'else' : String(i + 1),
						when: e.when ?? '',
						taken: taken.has(e.index)
					}))
				}
			};
		});

		const isMatch = new Set(schema.nodes.filter((n) => n.type === 'match').map((n) => n.id));
		edges = schema.edges.map((e) => {
			const broken = problems.some((p) => p.edge === e.index && p.level === 'error');
			const match = isMatch.has(e.from);
			return {
				id: `e${e.index}`,
				source: e.from,
				sourceHandle: match ? `b${outEdges(schema, e.from).indexOf(e)}` : undefined,
				target: e.to,
				targetHandle: mergeInputs.has(e.to) ? `in${mergeInputs.get(e.to)!.indexOf(e.index)}` : undefined,
				label: match ? (e.isElse ? 'それ以外' : (e.when ?? '?')) : undefined,
				class: [broken ? 'broken' : taken.has(e.index) ? 'taken' : '', e.isElse ? 'else' : '']
					.join(' ')
					.trim(),
				selectable: false,
				deletable: false
			};
		});
	});
</script>

<div class="graph">
	{#key structureKey}
		<SvelteFlow
			bind:nodes
			bind:edges
			{nodeTypes}
			fitView
			fitViewOptions={{ padding: 0.15 }}
			forceColorMode="light"
			minZoom={0.2}
			nodesConnectable={false}
			onnodeclick={({ node }) => (selected = node.id)}
			onpaneclick={() => (selected = null)}
			onnodedragstop={({ nodes: moved }) =>
				onmove(
					moved.map((n) => ({
						id: n.id,
						pos: [Math.round(n.position.x), Math.round(n.position.y)]
					}))
				)}
		>
			<Background variant={BackgroundVariant.Lines} gap={24} />
			<Controls showLock={false} />
		</SvelteFlow>
	{/key}

	{#if selectedMatch}
		<div class="inspector">
			<MatchInspector {schema} matchId={selectedMatch.id} {onwhen} onclose={() => (selected = null)} />
		</div>
	{:else}
		<p class="tip">分岐ノード(六角形)をクリックすると、条件を編集できます</p>
	{/if}
</div>

<style>
	.graph {
		position: relative;
		height: 100%;
		--xy-background-color-default: var(--canvas);
		--xy-background-pattern-color-default: #e1e5ec;
		--xy-edge-stroke-default: #a7afbd;
		--xy-edge-stroke-width-default: 1.6;
		--xy-edge-label-color-default: var(--text-2);
		--xy-edge-label-background-color-default: transparent;
		--xy-controls-button-background-color-default: var(--surface);
		--xy-controls-button-background-color-hover-default: var(--surface-2);
		--xy-controls-button-border-color-default: var(--line);
		--xy-attribution-background-color-default: transparent;
	}
	.graph :global(.svelte-flow__edge-label) {
		padding: 2px 8px;
		border: 1px solid #f3dcb5;
		border-radius: 999px;
		background: #fffaf0;
		color: #92400e;
		font-family: var(--mono);
		font-size: 10.5px;
		box-shadow: var(--shadow-sm);
	}
	.graph :global(.svelte-flow__edge.else .svelte-flow__edge-label) {
		border-color: var(--line);
		background: var(--surface);
		color: var(--muted);
		font-family: var(--sans);
	}
	.graph :global(.svelte-flow__edge.taken path.svelte-flow__edge-path) {
		stroke: var(--accent);
		stroke-width: 2.6;
	}
	.graph :global(.svelte-flow__edge.taken .svelte-flow__edge-label) {
		border-color: var(--accent);
		background: var(--accent);
		color: #fff;
	}
	.graph :global(.svelte-flow__edge.broken path.svelte-flow__edge-path) {
		stroke: var(--danger);
		stroke-dasharray: 5 4;
	}
	.graph :global(.svelte-flow__controls) {
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		box-shadow: var(--shadow-sm);
	}
	.inspector {
		position: absolute;
		top: 12px;
		right: 12px;
		width: min(400px, calc(100% - 24px));
		max-height: calc(100% - 24px);
		overflow: auto;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		box-shadow: var(--shadow);
	}
	.tip {
		position: absolute;
		top: 12px;
		right: 12px;
		margin: 0;
		padding: 5px 10px;
		border-radius: 999px;
		background: rgb(255 255 255 / 0.85);
		color: var(--muted);
		font-size: 11.5px;
		pointer-events: none;
	}
</style>
