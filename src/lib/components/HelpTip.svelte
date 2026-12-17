<!--
	「?」アイコン。マウスを乗せるか、キーボードでフォーカスすると解説を吹き出しで出す。
	吹き出しは body の直下に移して position: fixed で置く。回答ペーンはすりガラス
	(backdrop-filter)なので、ペーンの中に置くと fixed の基準がペーンになってずれ、端で切れる。
-->
<script lang="ts">
	import CircleHelp from '@lucide/svelte/icons/circle-question-mark';

	let { text, label = 'ヘルプ' }: { text: string; label?: string } = $props();

	let icon = $state<HTMLElement>();
	let pos = $state<{ left: number; top: number; above: boolean } | null>(null);
	const WIDTH = 280;
	const id = `help-${Math.random().toString(36).slice(2, 8)}`;

	function show() {
		if (!icon) return;
		const r = icon.getBoundingClientRect();
		const left = Math.min(Math.max(8, r.left + r.width / 2 - WIDTH / 2), innerWidth - WIDTH - 8);
		// 下に余裕が無ければ上に出す
		const above = r.bottom + 160 > innerHeight;
		pos = { left, top: above ? r.top - 8 : r.bottom + 8, above };
	}
	const hide = () => (pos = null);

	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}

	// 回答ペーンなど、中の要素がスクロールしても吹き出しが取り残されないように閉じる
	$effect(() => {
		if (!pos) return;
		addEventListener('scroll', hide, true);
		return () => removeEventListener('scroll', hide, true);
	});
</script>

<!-- 選択肢の label の中に置くので、押しても選択肢が選ばれないようにする -->
<button
	type="button"
	class="help"
	bind:this={icon}
	aria-label={label}
	aria-describedby={pos ? id : undefined}
	onmouseenter={show}
	onmouseleave={hide}
	onfocus={show}
	onblur={hide}
	onclick={(e) => {
		e.preventDefault();
		e.stopPropagation();
		// マウスなら乗せた時点で出ている。タッチ操作ではタップで出す
		show();
	}}
	onkeydown={(e) => e.key === 'Escape' && pos && (e.stopPropagation(), hide())}
>
	<CircleHelp size={15} />
</button>

{#if pos}
	<div
		{id}
		class="tip"
		use:portal
		class:above={pos.above}
		role="tooltip"
		style:left="{pos.left}px"
		style:top="{pos.top}px"
		style:width="{WIDTH}px"
	>
		{text}
	</div>
{/if}

<style>
	.help {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 22px;
		height: 22px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: none;
		color: var(--muted);
		vertical-align: middle;
		cursor: help;
	}
	.help:hover,
	.help:focus-visible {
		background: var(--accent-soft);
		color: var(--accent);
	}
	.tip {
		position: fixed;
		z-index: 100;
		padding: 9px 12px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: var(--shadow);
		color: var(--text);
		font-size: 12.5px;
		font-weight: 400;
		line-height: 1.65;
		white-space: pre-line;
		pointer-events: none;
	}
	.tip.above {
		transform: translateY(-100%);
	}
</style>
