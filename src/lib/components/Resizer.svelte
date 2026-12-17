<!--
	ペーンの端に置く、大きさ変更のつまみ。
	edge はつまみがペーンのどの端にあるか(left: 右側のペーンの左端、right: 左側のペーンの右端、top: 下側のペーンの上端)。
	ドラッグ中は body に dg-resizing を付け、文字選択や図の操作を止める(app.css)。
-->
<script lang="ts">
	let {
		value = $bindable(),
		edge,
		min,
		max,
		reset,
		label
	}: {
		value: number;
		edge: 'left' | 'right' | 'top';
		min: number;
		/** 最大値は画面の大きさで変わるので、その都度計算する */
		max: () => number;
		/** ダブルクリックで戻す大きさ */
		reset: number;
		label: string;
	} = $props();

	const vertical = $derived(edge !== 'top');
	const clamp = (v: number) => Math.round(Math.min(Math.max(min, max()), Math.max(min, v)));

	function start(e: PointerEvent) {
		if (e.button !== 0) return;
		e.preventDefault();
		const from = edge === 'top' ? e.clientY : e.clientX;
		const base = value;
		// 左端・上端のつまみは、外へ引くほど大きくなる
		const sign = edge === 'right' ? 1 : -1;
		document.body.classList.add('dg-resizing', vertical ? 'dg-resizing-x' : 'dg-resizing-y');
		const move = (ev: PointerEvent) => {
			value = clamp(base + sign * ((edge === 'top' ? ev.clientY : ev.clientX) - from));
		};
		const up = () => {
			document.body.classList.remove('dg-resizing', 'dg-resizing-x', 'dg-resizing-y');
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
		};
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
	}

	/** キーボードでも変えられるように(矢印キーで 24px ずつ) */
	function key(e: KeyboardEvent) {
		const grow: Record<typeof edge, string> = { left: 'ArrowLeft', right: 'ArrowRight', top: 'ArrowUp' };
		const shrink: Record<typeof edge, string> = { left: 'ArrowRight', right: 'ArrowLeft', top: 'ArrowDown' };
		const d = e.key === grow[edge] ? 24 : e.key === shrink[edge] ? -24 : 0;
		if (!d) return;
		e.preventDefault();
		value = clamp(value + d);
	}
</script>

<!-- 大きさを変えられる区切り線(role=separator)はフォーカスとキー操作を受け付けてよい -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class="resizer {edge}"
	role="separator"
	aria-orientation={vertical ? 'vertical' : 'horizontal'}
	aria-label={label}
	aria-valuenow={value}
	tabindex="0"
	title="ドラッグで大きさを変更(ダブルクリックで元に戻す)"
	onpointerdown={start}
	onkeydown={key}
	ondblclick={() => (value = clamp(reset))}
></div>

<style>
	/* 見た目は細い線、つかめる幅は広め */
	.resizer {
		position: absolute;
		z-index: 6;
	}
	.resizer.left,
	.resizer.right {
		top: 0;
		bottom: 0;
		width: 8px;
		cursor: col-resize;
	}
	.resizer.left {
		left: -4px;
	}
	.resizer.right {
		right: -4px;
	}
	.resizer.top {
		top: -4px;
		left: 0;
		right: 0;
		height: 8px;
		cursor: row-resize;
	}
	.resizer::after {
		content: '';
		position: absolute;
		background: transparent;
		transition: background 0.15s;
	}
	.resizer.left::after,
	.resizer.right::after {
		top: 0;
		bottom: 0;
		left: 3px;
		width: 2px;
	}
	.resizer.top::after {
		left: 0;
		right: 0;
		top: 3px;
		height: 2px;
	}
	.resizer:hover::after,
	.resizer:focus-visible::after,
	:global(body.dg-resizing) .resizer:active::after {
		background: var(--accent);
	}
	.resizer:focus-visible {
		outline: none;
	}
</style>
