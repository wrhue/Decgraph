<!-- 単体HTMLビルド(npm run build:single)用。中身は通常のレイアウトをそのまま使う -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Layout from '../routes/+layout.svelte';

	let { children }: { children: Snippet } = $props();
</script>

<Layout {children} />
