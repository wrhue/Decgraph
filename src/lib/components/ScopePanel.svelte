<script lang="ts">
	import Braces from '@lucide/svelte/icons/braces';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { FUNCTIONS } from '#lib/core/expr.ts';
	import { scopeAt } from '#lib/core/schema.ts';
	import type { Schema } from '#lib/core/types.ts';
	import { ANSWER_LABEL, PARAM_LABEL } from '#lib/labels.ts';

	let { schema, nodeId }: { schema: Schema; nodeId: string } = $props();

	const KEY = 'decgraph.scope-open';
	let open = $state(typeof localStorage === 'undefined' || localStorage.getItem(KEY) !== '0');
	function toggle() {
		open = !open;
		try {
			localStorage.setItem(KEY, open ? '1' : '0');
		} catch {
			// 保存できなくても表示は切り替える
		}
	}

	const scope = $derived(scopeAt(schema, nodeId));
	const total = $derived(scope.questions.length + scope.params.length + scope.vars.length);

	/** クリックで式に書く名前をコピーする */
	let copied = $state<string | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	async function copy(ref: string) {
		try {
			await navigator.clipboard.writeText(ref);
			copied = ref;
			clearTimeout(timer);
			timer = setTimeout(() => (copied = null), 1200);
		} catch {
			// クリップボードが使えない環境では何もしない
		}
	}
</script>

{#snippet refBtn(ref: string)}
	<button class="ref" onclick={() => copy(ref)} title="クリックでコピー">
		<code>{ref}</code>
		{#if copied === ref}<span class="copied">コピーしました</span>{/if}
	</button>
{/snippet}

<section class="scope" aria-label="この時点で使える値">
	<button class="head" onclick={toggle} aria-expanded={open}>
		<span class="icon"><Braces size={14} /></span>
		<span class="title"><code>{nodeId}</code> の時点で使える値</span>
		<span class="count">{total}</span>
		<span class="chev" class:open><ChevronDown size={15} /></span>
	</button>

	{#if open}
		<div class="body">
			<h4>設問(上流で回答済み)</h4>
			{#if scope.noQuestions}
				<p class="hint">割り込みはどこからでも起きるので、条件では設問を読めません。$変数 と ::パラメーター を使います。</p>
			{:else}
				{#each scope.questions as q (q.node.id)}
					<div class="item">
						{@render refBtn(q.node.id)}
						<span class="type">{ANSWER_LABEL[q.node.answer ?? 'text']}</span>
						{#if q.maybe}<span class="warn" title="この設問を通らずにここへ来る経路があります。その場合は未回答(null)です">未回答のことあり</span>{/if}
						{#if q.node.label}<span class="label">{q.node.label}</span>{/if}
						{#if q.props.length}
							<div class="props">
								{#each q.props as p (p)}{@render refBtn(`${q.node.id}.${p}`)}{/each}
							</div>
						{/if}
					</div>
				{:else}
					<p class="hint">上流に設問はありません。</p>
				{/each}
			{/if}

			{#if scope.params.length}
				<h4>パラメーター</h4>
				{#each scope.params as p (p.name)}
					<div class="item">
						{@render refBtn(`::${p.name}`)}
						<span class="type">{PARAM_LABEL[p.type]}</span>
						{#if p.label}<span class="label">{p.label}</span>{/if}
					</div>
				{/each}
			{/if}

			{#if scope.vars.length}
				<h4>変数</h4>
				{#each scope.vars as v (v.def.name)}
					<div class="item">
						{@render refBtn(`$${v.def.name}`)}
						<span class="type">数値</span>
						{#if v.def.label}<span class="label">{v.def.label}</span>{/if}
						<span class="note">
							{#if v.writers.length}
								{scope.noQuestions ? '書き換えうる加算' : '上流で書き換え'}: {v.writers.join(', ')}
							{:else}
								上流で書き換えなし(初期値 {v.def.default} のまま)
							{/if}
						</span>
					</div>
				{/each}
			{/if}

			<h4>関数</h4>
			<p class="fns">{#each Object.keys(FUNCTIONS) as f (f)}<code>{f}()</code>{/each}</p>
		</div>
	{/if}
</section>

<style>
	.scope {
		font-size: 12px;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 10px 14px;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 6px;
		background: var(--accent);
		color: #fff;
	}
	.title {
		font-size: 12.5px;
		font-weight: 600;
	}
	.count {
		padding: 0 7px;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--muted);
		font-size: 11px;
	}
	.chev {
		display: grid;
		margin-left: auto;
		color: var(--muted);
		transition: transform 0.15s;
	}
	.chev:not(.open) {
		transform: rotate(-90deg);
	}
	.body {
		padding: 0 14px 12px;
	}
	h4 {
		margin: 10px 0 4px;
		color: var(--muted);
		font-size: 11px;
		font-weight: 600;
	}
	.item {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 8px;
		padding: 3px 0;
		border-bottom: 1px solid var(--line);
	}
	.item:last-of-type {
		border-bottom: 0;
	}
	.ref {
		position: relative;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		cursor: copy;
	}
	.ref code {
		color: var(--accent-deep);
		font-weight: 600;
	}
	.ref:hover code {
		text-decoration: underline;
	}
	.copied {
		position: absolute;
		top: -20px;
		left: 0;
		padding: 1px 6px;
		border-radius: 4px;
		background: var(--text);
		color: var(--surface);
		font-size: 10.5px;
		white-space: nowrap;
	}
	.type {
		color: var(--muted);
		font-size: 11px;
	}
	.warn {
		padding: 0 5px;
		border-radius: 4px;
		background: rgb(245 158 11 / 0.15);
		color: var(--amber);
		font-size: 10.5px;
	}
	.label {
		flex-basis: 100%;
		color: var(--text-2);
	}
	.note {
		flex-basis: 100%;
		color: var(--muted);
		font-size: 11px;
	}
	.props {
		display: flex;
		flex-wrap: wrap;
		flex-basis: 100%;
		gap: 2px 10px;
		padding-left: 10px;
	}
	.fns {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 10px;
		margin: 0;
		color: var(--text-2);
	}
	.hint {
		margin: 0;
	}
</style>
