<script lang="ts">
	import { untrack } from 'svelte';
	import { checkAnswer, normalizeAnswer } from '#lib/core/play.ts';
	import type { NodeDef, Scalar, Value } from '#lib/core/types.ts';

	let {
		node,
		initial,
		canBack,
		onnext,
		onback
	}: {
		node: NodeDef;
		/** 以前この設問に答えた値。あれば入力欄に戻す */
		initial: Value;
		canBack: boolean;
		onnext: (value: Value) => void;
		onback: () => void;
	} = $props();

	// 親が設問ごとに key を付けて作り直すので、初期値として読むだけでよい
	const init = untrack(() => initial);
	let text = $state(typeof init === 'string' ? init : '');
	let num = $state<number | null>(typeof init === 'number' ? init : null);
	let choice = $state<Scalar | null>(Array.isArray(init) ? null : init);
	let multi = $state<Scalar[]>(Array.isArray(init) ? init : []);
	let error = $state<string | null>(null);

	function submit(e: SubmitEvent) {
		e.preventDefault();
		const raw: Value =
			node.answer === 'number'
				? num
				: node.answer === 'boolean' || node.answer === 'select'
					? choice
					: node.answer === 'multi_select'
						? // 選んだ順ではなく options の順で記録する
							(node.options ?? []).map((o) => o.value).filter((v) => multi.includes(v))
						: text.trim();
		const value = normalizeAnswer(raw);
		error = checkAnswer(node, value);
		if (!error) onnext(value);
	}
</script>

<form onsubmit={submit}>
	<label class="question" for="answer">{node.label ?? node.id}</label>
	<div class="meta">
		<code>{node.id}</code>
		<span>{node.answer}</span>
		{#if !node.required}<span>任意</span>{/if}
	</div>

	<div class="input">
		{#if node.answer === 'number'}
			<!-- svelte-ignore a11y_autofocus -->
			<input id="answer" type="number" step="any" bind:value={num} autofocus />
		{:else if node.answer === 'date'}
			<!-- svelte-ignore a11y_autofocus -->
			<input id="answer" type="date" bind:value={text} autofocus />
		{:else if node.answer === 'boolean'}
			<label class="option"><input type="radio" bind:group={choice} value={true} /> はい</label>
			<label class="option"><input type="radio" bind:group={choice} value={false} /> いいえ</label>
		{:else if node.answer === 'select'}
			{#each node.options ?? [] as o (o.value)}
				<label class="option"><input type="radio" bind:group={choice} value={o.value} /> {o.label}</label>
			{/each}
		{:else if node.answer === 'multi_select'}
			{#each node.options ?? [] as o (o.value)}
				<label class="option"><input type="checkbox" bind:group={multi} value={o.value} /> {o.label}</label>
			{/each}
		{:else}
			<!-- svelte-ignore a11y_autofocus -->
			<input id="answer" type="text" bind:value={text} autofocus />
		{/if}
	</div>

	{#if error}<p class="error" role="alert">{error}</p>{/if}

	<div class="actions">
		<button type="button" onclick={onback} disabled={!canBack}>戻る</button>
		<button type="submit" class="primary">次へ</button>
	</div>
</form>

<style>
	.question {
		display: block;
		font-size: 18px;
		font-weight: 600;
		line-height: 1.4;
		text-wrap: balance;
	}
	.meta {
		display: flex;
		gap: 8px;
		margin-top: 4px;
		font-size: 11px;
		color: var(--muted);
	}
	.input {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-top: 16px;
	}
	.input > input {
		font-size: 15px;
		padding: 8px 10px;
	}
	.option {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border: 1px solid var(--line);
		border-radius: 6px;
		cursor: pointer;
	}
	.option:has(input:checked) {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.error {
		margin: 8px 0 0;
		color: var(--danger);
		font-size: 13px;
	}
	.actions {
		display: flex;
		justify-content: space-between;
		margin-top: 20px;
	}
</style>
