<!--
	設定とドキュメントの画面。エディタの上に全面で重ねる。
	別のページ(ルート)に移ると編集中のスキーマや回答が消えてしまうので、エディタは裏に残したままにする。
-->
<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Monitor from '@lucide/svelte/icons/monitor';
	import Moon from '@lucide/svelte/icons/moon';
	import Settings from '@lucide/svelte/icons/settings';
	import Sun from '@lucide/svelte/icons/sun';
	import { setTheme, theme, type ThemeMode } from '#lib/theme.svelte.ts';

	let { page, onclose }: { page: 'settings' | 'docs'; onclose: () => void } = $props();

	const THEMES: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
		{ mode: 'light', label: 'ライト', icon: Sun },
		{ mode: 'dark', label: 'ダーク', icon: Moon },
		{ mode: 'system', label: 'OS に合わせる', icon: Monitor }
	];
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<div class="page" role="dialog" aria-modal="true" aria-label={page === 'settings' ? '設定' : 'ドキュメント'}>
	<div class="bar">
		<button class="btn ghost" onclick={onclose}><ArrowLeft size={15} />エディタに戻る</button>
	</div>

	<div class="body">
		{#if page === 'settings'}
			<h1><Settings size={20} />設定</h1>

			<section class="card">
				<h2>表示</h2>
				<div class="setting">
					<div>
						<p class="name">テーマ</p>
						<p class="hint">画面の配色です。OS に合わせると、OS の設定が変わったときに自動で切り替わります。</p>
					</div>
					<div class="segmented" role="radiogroup" aria-label="テーマ">
						{#each THEMES as t (t.mode)}
							<button role="radio" aria-checked={theme.mode === t.mode} onclick={() => setTheme(t.mode)}>
								<t.icon size={15} />{t.label}
							</button>
						{/each}
					</div>
				</div>
			</section>
		{:else}
			<h1><BookOpen size={20} />ドキュメント</h1>
			<section class="card">
				<p class="soon">準備中です。</p>
			</section>
		{/if}
	</div>
</div>

<style>
	.page {
		position: fixed;
		inset: 0;
		z-index: 50;
		display: flex;
		flex-direction: column;
		overflow: auto;
		background: var(--bg);
	}
	.bar {
		display: flex;
		align-items: center;
		height: 52px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
		background: var(--surface);
	}
	.body {
		width: min(720px, 100% - 32px);
		margin: 32px auto;
	}
	h1 {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 0 0 20px;
		font-size: 22px;
	}
	.card {
		padding: 18px 20px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		box-shadow: var(--shadow-sm);
	}
	h2 {
		margin: 0 0 14px;
		color: var(--muted);
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.04em;
	}
	.setting {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
	}
	.name {
		margin: 0 0 2px;
		font-size: 14px;
		font-weight: 600;
	}
	.hint {
		margin: 0;
		max-width: 340px;
		color: var(--text-2);
		font-size: 12px;
	}
	.segmented {
		display: flex;
		padding: 3px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface-2);
	}
	.segmented button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 14px;
		border: none;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--text-2);
		cursor: pointer;
	}
	.segmented button:hover {
		color: var(--text);
	}
	.segmented button[aria-checked='true'] {
		background: var(--surface);
		color: var(--accent);
		font-weight: 600;
		box-shadow: var(--shadow-sm);
	}
	.soon {
		margin: 0;
		color: var(--text-2);
		font-size: 14px;
	}
</style>
