<script lang="ts" module>
	import type { Node } from '@xyflow/svelte';
	import type { NodeDef } from '#lib/core/types.ts';

	export type FlowNodeData = {
		node: NodeDef;
		/** 再生中の状態 */
		state: 'idle' | 'visited' | 'current';
		problem: 'error' | 'warning' | null;
	};
	export type FlowNodeType = Node<FlowNodeData, 'dg'>;
</script>

<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import { NODE_W } from '#lib/core/layout.ts';

	let { data }: NodeProps<FlowNodeType> = $props();
	const node = $derived(data.node);
	const kind = $derived(node.type === 'question' ? (node.answer ?? '') : node.type);
</script>

<div
	class="node {node.type} {data.state}"
	class:error={data.problem === 'error'}
	class:warning={data.problem === 'warning'}
	style:width="{NODE_W}px"
>
	{#if node.type !== 'start'}
		<Handle type="target" position={Position.Top} />
	{/if}
	<div class="head">
		<span class="id">{node.id}</span>
		<span class="kind">{kind}</span>
	</div>
	{#if node.label}
		<div class="label" title={node.label}>{node.label}</div>
	{/if}
	<Handle type="source" position={Position.Bottom} />
</div>

<style>
	.node {
		box-sizing: border-box;
		padding: 8px 10px;
		border: 1.5px solid var(--line-strong);
		border-radius: 6px;
		background: var(--surface);
		font-size: 12px;
		line-height: 1.35;
	}
	.node.start {
		border-radius: 999px;
		background: var(--surface-2);
	}
	.node.match {
		border-style: dashed;
		background: var(--match-bg);
	}
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
	}
	.id {
		font-family: var(--mono);
		font-size: 13px;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.kind {
		flex: none;
		font-family: var(--mono);
		font-size: 10px;
		color: var(--muted);
	}
	.label {
		margin-top: 2px;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.node.visited {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.node.current {
		border-color: var(--accent);
		border-style: solid;
		background: var(--surface);
		box-shadow: 0 0 0 3px var(--accent-ring);
	}
	.node.warning {
		border-color: var(--warn);
	}
	.node.error {
		border-color: var(--danger);
		border-style: solid;
	}
	:global(.svelte-flow__node.selected) .node {
		outline: 2px solid var(--text);
		outline-offset: 2px;
	}
</style>
