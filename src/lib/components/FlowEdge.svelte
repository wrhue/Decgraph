<script lang="ts" module>
	import type { Edge } from '@xyflow/svelte';

	export type FlowEdgeData = {
		/** 線とラベルの両方に付けるクラス(taken / else / broken / hovered) */
		cls: string;
		/** マウスが線かラベルに乗った / 離れた */
		onhover: (on: boolean) => void;
	};
	export type FlowEdgeType = Edge<FlowEdgeData, 'dg'>;
</script>

<script lang="ts">
	import { BaseEdge, EdgeLabel, getBezierPath, type EdgeProps } from '@xyflow/svelte';

	let {
		id,
		label,
		data,
		sourceX,
		sourceY,
		targetX,
		targetY,
		sourcePosition,
		targetPosition
	}: EdgeProps<FlowEdgeType> = $props();

	const geometry = $derived(
		getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })
	);
</script>

<!-- 線の当たり判定(太い透明な線)に乗ったら強調する -->
<BaseEdge
	{id}
	path={geometry[0]}
	interactionWidth={18}
	onpointerenter={() => data?.onhover(true)}
	onpointerleave={() => data?.onhover(false)}
/>

{#if label}
	<!-- ラベルは別の層に描かれるので、こちらにも同じクラスとホバー処理を付ける -->
	<EdgeLabel
		x={geometry[1]}
		y={geometry[2]}
		class={['dg-label', data?.cls]}
		onpointerenter={() => data?.onhover(true)}
		onpointerleave={() => data?.onhover(false)}
	>
		{label}
	</EdgeLabel>
{/if}
