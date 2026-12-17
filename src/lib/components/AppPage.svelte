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
	import { marked } from 'marked';
	// ドキュメントは docs/ の .md に書き、GitHub でもこの画面でも同じものを読めるようにしている
	import guide from '../../../docs/guide.md?raw';
	import templates from '../../../docs/templates.md?raw';

	let { page, onclose }: { page: 'settings' | 'docs'; onclose: () => void } = $props();

	const THEMES: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
		{ mode: 'light', label: 'ライト', icon: Sun },
		{ mode: 'dark', label: 'ダーク', icon: Moon },
		{ mode: 'system', label: 'OS に合わせる', icon: Monitor }
	];

	// 自分で書いた .md なので、HTML として表示してよい
	const DOCS = [
		{ title: '使い方', md: guide },
		{ title: 'テンプレートの仕様', md: templates }
	].map((d) => ({
		...d,
		html: marked.parse(d.md, { async: false }),
		/** 目次。見出し(## と ###)の順番で、表示した h2・h3 と対応させる */
		toc: [...d.md.matchAll(/^(##|###) (.+)$/gm)].map((m) => ({ title: m[2], deep: m[1] === '###' }))
	}));
	let current = $state(0);
	const shown = $derived(DOCS[current]);
	let doc = $state<HTMLElement>();
	let scroller = $state<HTMLElement>();
	const jump = (i: number) =>
		doc?.querySelectorAll('h2, h3')[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	const open = (i: number) => {
		current = i;
		scroller?.scrollTo({ top: 0 });
	};
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<div class="page" bind:this={scroller} role="dialog" aria-modal="true" aria-label={page === 'settings' ? '設定' : 'ドキュメント'}>
	<div class="bar">
		<button class="btn ghost" onclick={onclose}><ArrowLeft size={15} />エディタに戻る</button>
	</div>

	<div class="body" class:wide={page === 'docs'}>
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
			<div class="docs">
				<nav class="toc" aria-label="目次">
					<p class="toc-title"><BookOpen size={14} />ドキュメント</p>
					{#each DOCS as d, i (i)}
						<button class="doc-link" aria-current={i === current ? 'page' : undefined} onclick={() => open(i)}>
							{d.title}
						</button>
						{#if i === current}
							{#each d.toc as t, j (j)}
								<button class="sub" class:deep={t.deep} onclick={() => jump(j)}>{t.title}</button>
							{/each}
						{/if}
					{/each}
				</nav>
				<article class="card doc" bind:this={doc}>
					{@html shown.html}
				</article>
			</div>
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

	/* ---------------- ドキュメント */
	.body.wide {
		width: min(1040px, 100% - 32px);
	}
	.docs {
		display: grid;
		grid-template-columns: 200px minmax(0, 1fr);
		gap: 24px;
		align-items: start;
	}
	.toc {
		position: sticky;
		top: 16px;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.toc-title {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 6px;
		color: var(--muted);
		font-size: 12px;
		font-weight: 600;
	}
	.toc button {
		padding: 5px 10px;
		border: none;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--text-2);
		text-align: left;
		cursor: pointer;
	}
	.toc button:hover {
		background: var(--accent-softer);
		color: var(--accent);
	}
	.toc .doc-link {
		color: var(--text);
		font-weight: 600;
	}
	.toc .doc-link[aria-current='page'] {
		color: var(--accent);
	}
	.toc .sub {
		padding-left: 22px;
		font-size: 12.5px;
	}
	.toc .sub.deep {
		padding-top: 3px;
		padding-bottom: 3px;
		padding-left: 34px;
		color: var(--muted);
		font-size: 12px;
	}
	@media (max-width: 760px) {
		.docs {
			grid-template-columns: 1fr;
		}
		.toc {
			position: static;
		}
	}

	.doc {
		padding: 8px 32px 32px;
		font-size: 14px;
		line-height: 1.8;
	}
	.doc :global(h1) {
		margin: 20px 0 8px;
		font-size: 24px;
	}
	.doc :global(h2) {
		margin: 40px 0 12px;
		padding-bottom: 6px;
		border-bottom: 1px solid var(--line);
		font-size: 18px;
		scroll-margin-top: 16px;
	}
	.doc :global(h3) {
		margin: 28px 0 8px;
		font-size: 15px;
		scroll-margin-top: 16px;
	}
	.doc :global(p),
	.doc :global(ul),
	.doc :global(ol) {
		margin: 0 0 12px;
	}
	.doc :global(li) {
		margin: 3px 0;
	}
	.doc :global(code) {
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--surface-2);
		color: var(--hl-key);
		font-size: 0.88em;
	}
	.doc :global(pre) {
		margin: 0 0 16px;
		padding: 12px 16px;
		overflow: auto;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface-2);
		line-height: 1.6;
	}
	.doc :global(pre code) {
		padding: 0;
		background: none;
		color: var(--text);
		font-size: 12.5px;
	}
	.doc :global(table) {
		width: 100%;
		margin: 0 0 16px;
		border-collapse: collapse;
		font-size: 13px;
	}
	.doc :global(th),
	.doc :global(td) {
		padding: 7px 10px;
		border: 1px solid var(--line);
		text-align: left;
		vertical-align: top;
	}
	.doc :global(th) {
		background: var(--surface-2);
		font-weight: 600;
	}
	.doc :global(hr) {
		margin: 32px 0 0;
		border: none;
		border-top: 1px solid var(--line);
	}
	.doc :global(h4) {
		margin: 20px 0 6px;
		font-size: 14px;
	}
	.doc :global(strong) {
		color: var(--text);
	}
</style>
