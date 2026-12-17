<!-- SvelteFlow の中に置き、指定されたノードが画面に収まるように視点を動かす -->
<script lang="ts" module>
	/** 図の上に重なっているペーンの大きさ(px) */
	export interface Insets {
		top: number;
		right: number;
		bottom: number;
		left: number;
	}
</script>

<script lang="ts">
	import { useSvelteFlow } from '@xyflow/svelte';
	import { untrack } from 'svelte';

	let { focus, insets }: { focus: { ids: string[]; seq: number } | null; insets: Insets } = $props();

	const flow = useSvelteFlow();

	const pad = (extra: number) => {
		const px = (n: number) => `${n + extra}px` as const;
		return { top: px(insets.top), right: px(insets.right), bottom: px(insets.bottom), left: px(insets.left) };
	};

	// 最初の全体表示は、ペーンの大きさが測れてから、ペーンに隠れない範囲でやり直す
	let fitted = false;
	$effect(() => {
		// 左のパネルの幅は固定なので、測ってから決まる右と上で判断する
		const { right, top } = insets;
		if (fitted || !right || !top) return;
		fitted = true;
		untrack(() => setTimeout(() => flow.fitView({ padding: pad(24), duration: 0 }), 30));
	});

	$effect(() => {
		const f = focus;
		if (!f || !f.ids.length) return;
		// fitView はノードの状態を読み書きするので、この effect の依存に入れない(入れると無限ループ)
		untrack(() => {
			// ペーンに隠れない範囲に収める。1つだけのときは周りに余白を多めに取る
			return flow.fitView({
				nodes: f.ids.map((id) => ({ id })),
				padding: pad(f.ids.length > 1 ? 32 : 160),
				maxZoom: 1.2,
				duration: 450
			});
		});
	});
</script>
