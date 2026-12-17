<script lang="ts">
	import { Background, Controls, SvelteFlow, type Edge } from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import { layout } from '#lib/core/layout.ts';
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
	// ノードの顔ぶれが変わったら作り直して全体を画面に収める
	const structureKey = $derived(schema.nodes.map((n) => n.id).join(','));

	let nodes = $state.raw<FlowNodeType[]>([]);
	let edges = $state.raw<Edge[]>([]);

	$effect(() => {
		const visited = new Set(result?.visited);
		const taken = new Set(result?.takenEdges);
		const level = (id: string) =>
			problems.some((p) => p.node === id && p.level === 'error')
				? 'error'
				: problems.some((p) => p.node === id)
					? 'warning'
					: null;

		nodes = schema.nodes.map((node) => ({
			id: node.id,
			type: 'dg',
			position: positions[node.id],
			selected: node.id === selected,
			deletable: false,
			data: {
				node,
				state: result?.current?.id === node.id ? 'current' : visited.has(node.id) ? 'visited' : 'idle',
				problem: level(node.id)
			}
		}));

		const isMatch = new Set(schema.nodes.filter((n) => n.type === 'match').map((n) => n.id));
		edges = schema.edges.map((e) => {
			const broken = problems.some((p) => p.edge === e.index && p.level === 'error');
			const order = outEdges(schema, e.from).indexOf(e) + 1;
			return {
				id: `e${e.index}`,
				source: e.from,
				target: e.to,
				label: isMatch.has(e.from) ? `${order}) ${e.when ?? '?'}` : undefined,
				class: broken ? 'broken' : taken.has(e.index) ? 'taken' : '',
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
			<Background />
			<Controls showLock={false} />
		</SvelteFlow>
	{/key}

	{#if selectedMatch}
		<div class="inspector">
			<MatchInspector {schema} matchId={selectedMatch.id} {onwhen} />
		</div>
	{/if}
</div>

<style>
	.graph {
		position: relative;
		height: 100%;
		--xy-edge-stroke-default: var(--line-strong);
		--xy-edge-label-color-default: var(--text);
		--xy-edge-label-background-color-default: var(--bg);
		--xy-background-color-default: var(--bg);
		--xy-handle-background-color-default: var(--line-strong);
		--xy-handle-border-color-default: var(--bg);
	}
	.graph :global(.svelte-flow__edge-label) {
		font-family: var(--mono);
		font-size: 11px;
	}
	.graph :global(.svelte-flow__edge.taken path.svelte-flow__edge-path) {
		stroke: var(--accent);
		stroke-width: 2.5;
	}
	.graph :global(.svelte-flow__edge.broken path.svelte-flow__edge-path) {
		stroke: var(--danger);
		stroke-dasharray: 4 3;
	}
	.inspector {
		position: absolute;
		top: 10px;
		right: 10px;
		width: min(380px, calc(100% - 20px));
		max-height: calc(100% - 20px);
		overflow: auto;
		background: var(--surface);
		border: 1px solid var(--line-strong);
		border-radius: 8px;
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.12);
	}
</style>
