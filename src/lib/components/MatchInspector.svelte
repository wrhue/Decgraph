<script lang="ts">
	import { ancestors, outEdges } from '#lib/core/schema.ts';
	import type { Schema } from '#lib/core/types.ts';
	import CaseRow, { type Variable } from './CaseRow.svelte';

	let {
		schema,
		matchId,
		onwhen
	}: {
		schema: Schema;
		matchId: string;
		onwhen: (edgeIndex: number, when: string) => void;
	} = $props();

	const cases = $derived(outEdges(schema, matchId));

	// 条件に使えるのは、上流の設問とグラフパラメーターだけ
	const variables = $derived.by((): Variable[] => {
		const upstream = ancestors(schema, matchId);
		return [
			...schema.nodes
				.filter((n) => n.type === 'question' && upstream.has(n.id))
				.map((n) => ({ ref: n.id, type: n.answer ?? 'text', options: n.options })),
			...schema.params.map((p) => ({ ref: `::${p.name}`, type: p.type }))
		];
	});
</script>

<div class="inspector">
	<h3><code>{matchId}</code> の分岐</h3>
	<p class="hint">上から順に評価し、最初に真になった枝へ進みます。</p>
	{#each cases as edge, i (`${edge.index}:${edge.when}`)}
		<CaseRow {edge} order={i + 1} {variables} {onwhen} />
	{:else}
		<p class="hint">この match から出る線がありません。</p>
	{/each}
</div>

<style>
	.inspector {
		padding: 12px;
		font-size: 12px;
	}
	h3 {
		margin: 0;
		font-size: 13px;
	}
	.hint {
		margin: 4px 0 0;
		color: var(--muted);
	}
</style>
