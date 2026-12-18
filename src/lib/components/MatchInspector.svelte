<script lang="ts">
	import Split from '@lucide/svelte/icons/split';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import X from '@lucide/svelte/icons/x';
	import { ancestors, outEdges } from '#lib/core/schema.ts';
	import type { Schema } from '#lib/core/types.ts';
	import CaseRow, { type Variable } from './CaseRow.svelte';

	let {
		schema,
		matchId,
		onwhen,
		onclose,
		open = true,
		ontoggle
	}: {
		schema: Schema;
		matchId: string;
		onwhen: (edgeIndex: number, when: string) => void;
		onclose: () => void;
		/** 中身を出すか。false なら見出しだけ */
		open?: boolean;
		ontoggle?: () => void;
	} = $props();

	const cases = $derived(outEdges(schema, matchId));

	// 条件に使えるのは、上流の設問とグラフパラメーターだけ
	const variables = $derived.by((): Variable[] => {
		const upstream = ancestors(schema, matchId);
		return [
			...schema.nodes
				.filter((n) => n.type === 'question' && upstream.has(n.id))
				.map((n) => ({ ref: n.id, label: n.label, type: n.answer ?? 'text', options: n.options })),
			...schema.params.map((p) => ({ ref: `::${p.name}`, label: p.label, type: p.type })),
			...schema.vars.map((v) => ({ ref: `$${v.name}`, label: v.label, type: 'number' as const }))
		];
	});
</script>

<div class="inspector">
	<div class="head">
		<span class="icon"><Split size={15} /></span>
		<div>
			<h3><code>{matchId}</code> の分岐</h3>
			<p class="hint">上から順に調べ、最初に当てはまった道へ進みます</p>
		</div>
		{#if ontoggle}
			<button class="btn icon ghost fold" class:open onclick={ontoggle} aria-expanded={open} aria-label={open ? 'たたむ' : '広げる'} title={open ? 'たたむ' : '広げる'}>
				<ChevronDown size={16} />
			</button>
		{/if}
		<button class="btn icon ghost" onclick={onclose} aria-label="閉じる"><X size={16} /></button>
	</div>
	{#if open}
	{#each cases as edge, i (`${edge.index}:${edge.when}`)}
		<CaseRow {edge} order={i + 1} {variables} {onwhen} />
	{:else}
		<p class="hint none">この分岐ノードから出る線がありません。</p>
	{/each}
	{/if}
</div>

<style>
	.inspector {
		padding: 14px;
	}
	.head {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		margin-bottom: 4px;
	}
	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 7px;
		background: var(--amber);
		color: #fff;
	}
	h3 {
		margin: 0;
		font-size: 13px;
	}
	.hint {
		margin: 1px 0 0;
	}
	.head > div {
		flex: 1;
		min-width: 0;
	}
	.fold :global(svg) {
		transform: rotate(-90deg);
		transition: transform 0.15s;
	}
	.fold.open :global(svg) {
		transform: none;
	}
	.none {
		margin-top: 12px;
	}
</style>
