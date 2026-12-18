<script lang="ts">
	import { Background, BackgroundVariant, Controls, SvelteFlow } from '@xyflow/svelte';
	import '@xyflow/svelte/dist/style.css';
	import { layout, nodeSize } from '#lib/core/layout.ts';
	import type { WalkResult } from '#lib/core/play.ts';
	import { inEdges, outEdges, type RefUsers } from '#lib/core/schema.ts';
	import type { Option, Problem, Schema } from '#lib/core/types.ts';
	import type { NodeField } from '#lib/core/yaml-edit.ts';
	import FlowEdge, { type FlowEdgeType } from './FlowEdge.svelte';
	import FlowFocus, { type Insets } from './FlowFocus.svelte';
	import FlowNode, { type FlowNodeType } from './FlowNode.svelte';
	import MatchInspector from './MatchInspector.svelte';
	import QuestionInspector from './QuestionInspector.svelte';
	import ScopePanel from './ScopePanel.svelte';
	import { resolvedTheme } from '#lib/theme.svelte.ts';

	let {
		schema,
		problems,
		result,
		onmove,
		onwhen,
		onselect,
		selected = $bindable(null),
		spotlight = null,
		focus = null,
		onfield,
		onoptions,
		onrename,
		insets = { top: 0, right: 0, bottom: 0, left: 0 }
	}: {
		schema: Schema;
		problems: Problem[];
		/** 再生中の経路。再生していなければ null */
		result: WalkResult | null;
		/** ノードをドラッグし終えたとき */
		onmove: (moved: { id: string; pos: [number, number] }[]) => void;
		/** 条件ビルダーで when を書き換えたとき */
		onwhen: (edgeIndex: number, when: string) => void;
		/** ノードをクリックしたとき */
		onselect?: (id: string) => void;
		/** 選択中のノード */
		selected?: string | null;
		/** 注目中の変数・パラメーターを使っているノードと線。それ以外を薄くする */
		spotlight?: RefUsers | null;
		/** このノードたちが画面に収まるように動かす。seq を変えると同じノードでももう一度 */
		focus?: { ids: string[]; seq: number } | null;
		/** 質問エディタからの書き換え */
		onfield: (id: string, key: NodeField, value: string | boolean | null) => void;
		onoptions: (id: string, options: Option[] | null) => void;
		onrename: (oldId: string, newId: string) => void;
		/** 図の上に重なっているペーンの幅・高さ(px)。全体表示や浮きパネルはこの内側に収める */
		insets?: Insets;
	} = $props();

	/** 選択中のノード。分岐と質問には、図の右上にエディタを出す */
	const selectedDef = $derived(schema.nodes.find((n) => n.id === selected) ?? null);
	const fitPadding = $derived({
		top: `${insets.top + 24}px`,
		right: `${insets.right + 24}px`,
		bottom: `${insets.bottom + 24}px`,
		left: `${insets.left + 24}px`
	} as const);

	const nodeTypes = { dg: FlowNode };
	const edgeTypes = { dg: FlowEdge };
	/** マウスが乗っている線の id */
	/** 質問・分岐の編集パネルを広げているか(たたむと見出しだけになり、スコープの一覧に場所を譲る) */
	const EDIT_KEY = 'decgraph.edit-open';
	let editOpen = $state(typeof localStorage === 'undefined' || localStorage.getItem(EDIT_KEY) !== '0');
	function toggleEdit() {
		editOpen = !editOpen;
		try {
			localStorage.setItem(EDIT_KEY, editOpen ? '1' : '0');
		} catch {
			// 保存できなくても表示は切り替える
		}
	}

	let hovered = $state<string | null>(null);
	const hoveredEdge = $derived(
		hovered ? schema.edges.find((e) => `e${e.index}` === hovered) ?? null : null
	);
	function hover(id: string, on: boolean) {
		if (on) hovered = id;
		else if (hovered === id) hovered = null;
	}

	const positions = $derived(layout(schema));
	// ノードの顔ぶれか分岐の数が変わったら作り直して全体を画面に収める
	const structureKey = $derived(
		schema.nodes
			.map((n) => `${n.id}:${outEdges(schema, n.id).length}:${inEdges(schema, n.id).length}`)
			.join(',')
	);

	let nodes = $state.raw<FlowNodeType[]>([]);
	let edges = $state.raw<FlowEdgeType[]>([]);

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
			out.set(
				n.id,
				inEdges(schema, n.id)
					.sort((a, b) => center(a.from) - center(b.from) || a.index - b.index)
					.map((e) => e.index)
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
					linked: hoveredEdge?.from === node.id || hoveredEdge?.to === node.id,
					spot: spotlight
						? spotlight.writes.includes(node.id)
							? 'write'
							: spotlight.reads.includes(node.id)
								? 'read'
								: 'dim'
						: null,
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
			const id = `e${e.index}`;
			const cls = [
				broken ? 'broken' : taken.has(e.index) ? 'taken' : '',
				e.isElse ? 'else' : '',
				hovered === id ? 'hovered' : '',
				spotlight ? (spotlight.edges.includes(e.index) ? 'spot' : 'dim') : ''
			]
				.filter(Boolean)
				.join(' ');
			return {
				id,
				type: 'dg',
				source: e.from,
				sourceHandle: match ? `b${outEdges(schema, e.from).indexOf(e)}` : undefined,
				target: e.to,
				targetHandle: mergeInputs.has(e.to) ? `in${mergeInputs.get(e.to)!.indexOf(e.index)}` : undefined,
				label: match ? (e.isElse ? 'それ以外' : (e.when ?? '?')) : undefined,
				class: cls,
				// 強調中の線は他の線より手前に描く
				zIndex: hovered === id ? 1000 : 0,
				data: { cls, onhover: (on: boolean) => hover(id, on) },
				selectable: false,
				deletable: false
			};
		});
	});
</script>

<div
	class="graph"
	style:--in-top="{insets.top}px"
	style:--in-right="{insets.right}px"
	style:--in-bottom="{insets.bottom}px"
	style:--in-left="{insets.left}px"
>
	{#key structureKey}
		<SvelteFlow
			bind:nodes
			bind:edges
			{nodeTypes}
			{edgeTypes}
			fitView
			fitViewOptions={{ padding: fitPadding }}
			forceColorMode={resolvedTheme()}
			minZoom={0.2}
			nodesConnectable={false}
			onnodeclick={({ node }) => {
				selected = node.id;
				onselect?.(node.id);
			}}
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
			<FlowFocus {focus} {insets} />
		</SvelteFlow>
	{/key}

	{#if selectedDef}
		<div class="side" class:edit-closed={!editOpen}>
			{#if selectedDef.type === 'match'}
				<div class="panel inspector">
					<MatchInspector
						{schema}
						matchId={selectedDef.id}
						{onwhen}
						onclose={() => (selected = null)}
						open={editOpen}
						ontoggle={toggleEdit}
					/>
				</div>
			{:else if selectedDef.type === 'question'}
				<div class="panel inspector">
					<QuestionInspector
						{schema}
						node={selectedDef}
						{onfield}
						{onoptions}
						onrename={(oldId, newId) => {
							onrename(oldId, newId);
							selected = newId;
						}}
						onclose={() => (selected = null)}
						open={editOpen}
						ontoggle={toggleEdit}
					/>
				</div>
			{/if}
			<div class="panel scope">
				<ScopePanel {schema} nodeId={selectedDef.id} />
			</div>
		</div>
	{:else}
		<p class="tip">ノードをクリックすると、その時点で使える値を確認できます(質問と分岐はここで編集も)</p>
	{/if}
</div>

<style>
	.graph {
		position: relative;
		height: 100%;
		/* Svelte Flow のダーク用の既定値(*-default)に負けないよう、優先される側の変数で指定する */
		--xy-background-color: var(--canvas);
		--xy-background-pattern-color: var(--grid);
		--xy-edge-stroke: var(--edge);
		--xy-edge-stroke-width: 1.6;
		--xy-edge-label-color: var(--text-2);
		--xy-edge-label-background-color: transparent;
		--xy-controls-button-background-color: var(--surface);
		--xy-controls-button-background-color-hover: var(--surface-2);
		--xy-controls-button-border-color: var(--line);
		--xy-controls-button-color: var(--text-2);
		--xy-controls-button-color-hover: var(--text);
		--xy-attribution-background-color: transparent;
	}
	/* 線のラベル(条件)。ラベルは別の層に描かれるので、線と同じクラスを dg-label に付けている */
	.graph :global(.dg-label) {
		padding: 2px 8px;
		border: 1px solid var(--note-line);
		border-radius: 999px;
		background: var(--note-bg);
		color: var(--note-text);
		font-family: var(--mono);
		font-size: 10.5px;
		box-shadow: var(--shadow-sm);
		transition:
			background 0.12s,
			color 0.12s;
	}
	.graph :global(.dg-label.else) {
		border-color: var(--line);
		background: var(--surface);
		color: var(--muted);
		font-family: var(--sans);
	}
	.graph :global(.dg-label.taken) {
		border-color: var(--path);
		background: var(--path);
		color: #fff;
	}
	.graph :global(.svelte-flow__edge-path) {
		transition:
			stroke 0.12s,
			stroke-width 0.12s;
	}
	.graph :global(.svelte-flow__edge.taken path.svelte-flow__edge-path) {
		stroke: var(--path);
		stroke-width: 2.6;
	}
	.graph :global(.svelte-flow__edge.broken path.svelte-flow__edge-path) {
		stroke: var(--danger);
		stroke-dasharray: 5 4;
	}

	/* 変数・パラメーターの注目中: 使っていない線を薄く、条件で読んでいる線を強調 */
	.graph :global(.svelte-flow__edge.dim) {
		opacity: 0.18;
	}
	.graph :global(.dg-label.dim) {
		opacity: 0.25;
	}
	.graph :global(.svelte-flow__edge.spot path.svelte-flow__edge-path) {
		stroke: var(--teal);
		stroke-width: 2.8;
	}
	.graph :global(.dg-label.spot) {
		border-color: var(--teal);
		background: var(--teal);
		color: #fff;
	}

	/* マウスが乗った線: 太く濃くし、ラベルも目立たせる */
	.graph :global(.svelte-flow__edge.hovered path.svelte-flow__edge-path) {
		stroke: var(--accent-deep);
		stroke-width: 3.4;
		filter: drop-shadow(0 0 3px rgb(37 99 235 / 0.45));
	}
	.graph :global(.svelte-flow__edge.hovered) {
		cursor: pointer;
	}
	.graph :global(.dg-label.hovered) {
		z-index: 1001 !important;
		border-color: var(--accent-deep);
		background: var(--accent-deep);
		color: #fff;
		font-weight: 600;
		box-shadow: 0 0 0 3px rgb(37 99 235 / 0.25), var(--shadow);
	}
	.graph :global(.svelte-flow__controls) {
		margin: 0 0 calc(var(--in-bottom) + 12px) calc(var(--in-left) + 12px);
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		box-shadow: var(--shadow-sm);
	}
	/* 右上に、編集パネルとスコープの一覧を縦に積む */
	.side {
		position: absolute;
		top: calc(var(--in-top) + 12px);
		right: calc(var(--in-right) + 12px);
		z-index: 5;
		display: flex;
		flex-direction: column;
		gap: 8px;
		/* 高さを決めておき、中のパネルの % 指定が効くようにする(余白はクリックを通す) */
		bottom: calc(var(--in-bottom) + 12px);
		width: min(400px, calc(100% - var(--in-left) - var(--in-right) - 24px));
		pointer-events: none;
	}
	.panel {
		min-height: 0;
		overflow: auto;
		pointer-events: auto;
		border: 1px solid var(--glass-line);
		border-radius: 12px;
		background: var(--glass-strong);
		box-shadow: var(--shadow);
		-webkit-backdrop-filter: var(--glass-blur);
		backdrop-filter: var(--glass-blur);
	}
	/* 両方広げているときは、編集パネルが縮み、一覧は高さの 4 割までを確保する */
	.inspector {
		flex: 0 1 auto;
		min-height: 64px;
	}
	.scope {
		flex: 0 0 auto;
		max-height: 40%;
	}
	/* 編集パネルをたたんだら、一覧は残りの高さを全部使う */
	.side.edit-closed .inspector {
		flex: none;
	}
	.side.edit-closed .scope {
		flex: 0 1 auto;
		max-height: none;
	}
	.tip {
		position: absolute;
		top: calc(var(--in-top) + 12px);
		right: calc(var(--in-right) + 12px);
		z-index: 5;
		margin: 0;
		padding: 5px 10px;
		border-radius: 999px;
		background: var(--glass-strong);
		color: var(--muted);
		font-size: 11.5px;
		pointer-events: none;
	}
</style>
