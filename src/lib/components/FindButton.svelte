<!-- 「使っているノードを図で探す」ボタン。数は使っているノードの数 -->
<script lang="ts">
	import ScanSearch from '@lucide/svelte/icons/scan-search';

	let { count, active, onclick }: { count: number; active: boolean; onclick: () => void } = $props();
</script>

<button
	class="find"
	class:active
	class:unused={count === 0}
	aria-pressed={active}
	title={active ? '注目をやめる(Esc)' : `使っているノード(${count})を図で探す`}
	{onclick}
>
	<ScanSearch size={14} />
	<span>{count}</span>
</button>

<style>
	.find {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 3px;
		height: 24px;
		padding: 0 7px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-2);
		font-size: 11px;
		cursor: pointer;
	}
	.find:hover {
		border-color: var(--teal);
		color: var(--teal);
	}
	.find.unused {
		color: var(--muted);
	}
	.find.active {
		border-color: var(--teal);
		background: var(--teal);
		color: #fff;
	}
</style>
