<script lang="ts">
	import Split from '@lucide/svelte/icons/split';
	import X from '@lucide/svelte/icons/x';
	import { ancestors, outEdges } from '#lib/core/schema.ts';
	import type { Schema } from '#lib/core/types.ts';
	import CaseRow, { type Variable } from './CaseRow.svelte';

	let {
		schema,
		matchId,
		onwhen,
		onclose
	}: {
		schema: Schema;
		matchId: string;
		onwhen: (edgeIndex: number, when: string) => void;
		onclose: () => void;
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
		<button class="btn icon ghost close" onclick={onclose} aria-label="閉じる"><X size={16} /></button>
	</div>
	{#each cases as edge, i (`${edge.index}:${edge.when}`)}
		<CaseRow {edge} order={i + 1} {variables} {onwhen} />
	{:else}
		<p class="hint none">この分岐ノードから出る線がありません。</p>
	{/each}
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
	.close {
		margin-left: auto;
	}
	.none {
		margin-top: 12px;
	}
</style>
