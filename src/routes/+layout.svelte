<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { Snippet } from 'svelte';

	// 単体HTML用のルート(src/routes-single)からも使うので、children だけを受け取る
	let { children }: { children: Snippet } = $props();
</script>

<svelte:head>
	<title>Decgraph</title>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
