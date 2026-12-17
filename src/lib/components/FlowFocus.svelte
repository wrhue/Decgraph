<!-- SvelteFlow の中に置き、指定されたノードが画面に収まるように視点を動かす -->
<script lang="ts">
	import { useSvelteFlow } from '@xyflow/svelte';
	import { untrack } from 'svelte';

	let { focus }: { focus: { ids: string[]; seq: number } | null } = $props();

	const flow = useSvelteFlow();

	$effect(() => {
		const f = focus;
		if (!f || !f.ids.length) return;
		// fitView はノードの状態を読み書きするので、この effect の依存に入れない(入れると無限ループ)
		untrack(() =>
			flow.fitView({
				nodes: f.ids.map((id) => ({ id })),
				padding: f.ids.length > 1 ? 0.25 : 1.2,
				maxZoom: 1.2,
				duration: 450
			})
		);
	});
</script>
