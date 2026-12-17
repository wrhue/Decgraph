<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { Snippet } from 'svelte';
	import { resolvedTheme } from '#lib/theme.svelte.ts';

	// 単体HTML用のルート(src/routes-single)からも使うので、children だけを受け取る
	let { children }: { children: Snippet } = $props();

	// 配色は <html data-theme> で切り替える(app.css)
	$effect(() => {
		document.documentElement.dataset.theme = resolvedTheme();
	});
</script>

<svelte:head>
	<title>Decgraph</title>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
