<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { untrack } from 'svelte';
	import { checkAnswer, normalizeAnswer } from '#lib/core/play.ts';
	import type { NodeDef, Scalar, Value } from '#lib/core/types.ts';
	import HelpTip from './HelpTip.svelte';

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
	<div class="question-row">
		<label class="question" for="answer">{node.label ?? node.id}</label>
		{#if node.help}<HelpTip text={node.help} label="この質問のヘルプ" />{/if}
	</div>
	{#if node.description}<p class="desc">{node.description}</p>{/if}
	<div class="meta">
		{#if node.required}<span class="req">必須</span>{:else}<span>任意</span>{/if}
		{#if node.answer === 'multi_select'}<span>いくつでも選べます</span>{/if}
	</div>

	<div class="input">
		{#if node.answer === 'number'}
			<!-- svelte-ignore a11y_autofocus -->
			<input id="answer" class="field" type="number" step="any" bind:value={num} autofocus />
		{:else if node.answer === 'date'}
			<!-- svelte-ignore a11y_autofocus -->
			<input id="answer" class="field" type="date" bind:value={text} autofocus />
		{:else if node.answer === 'boolean'}
			<div class="yesno">
				<label class="option"><input type="radio" bind:group={choice} value={true} /> はい</label>
				<label class="option"><input type="radio" bind:group={choice} value={false} /> いいえ</label>
			</div>
		{:else if node.answer === 'select'}
			{#each node.options ?? [] as o (o.value)}
				<label class="option">
					<input type="radio" bind:group={choice} value={o.value} />
					<span class="option-label">{o.label}</span>
					{#if o.help}<HelpTip text={o.help} label="「{o.label}」のヘルプ" />{/if}
				</label>
			{/each}
		{:else if node.answer === 'multi_select'}
			{#each node.options ?? [] as o (o.value)}
				<label class="option">
					<input type="checkbox" bind:group={multi} value={o.value} />
					<span class="option-label">{o.label}</span>
					{#if o.help}<HelpTip text={o.help} label="「{o.label}」のヘルプ" />{/if}
				</label>
			{/each}
		{:else}
			<!-- svelte-ignore a11y_autofocus -->
			<input id="answer" class="field" type="text" bind:value={text} autofocus />
		{/if}
	</div>

	{#if error}<p class="error" role="alert">{error}</p>{/if}

	<div class="actions">
		<button type="button" class="btn ghost" onclick={onback} disabled={!canBack}>
			<ArrowLeft size={15} />戻る
		</button>
		<button type="submit" class="btn primary large">次へ<ArrowRight size={16} /></button>
	</div>
</form>

<style>
	.question-row {
		display: flex;
		align-items: flex-start;
		gap: 4px;
	}
	.question-row :global(.help) {
		margin-top: 3px;
	}
	.option-label {
		flex: 1;
	}
	.question {
		display: block;
		font-size: 18px;
		font-weight: 700;
		line-height: 1.45;
		text-wrap: pretty;
	}
	.desc {
		margin: 6px 0 0;
		color: var(--text-2);
		font-size: 13px;
		line-height: 1.6;
	}
	.meta {
		display: flex;
		gap: 10px;
		margin-top: 4px;
		color: var(--muted);
		font-size: 11.5px;
	}
	.req {
		color: var(--accent);
	}
	.input {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-top: 16px;
	}
	.input > .field {
		height: 42px;
		padding: 0 12px;
		font-size: 15px;
	}
	.yesno {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
	.option {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		padding: 8px 14px;
		border: 1px solid var(--line-strong);
		border-radius: 10px;
		font-size: 14px;
		cursor: pointer;
		transition:
			border-color 0.12s,
			background 0.12s;
	}
	.option:hover {
		border-color: var(--accent-line-strong);
		background: var(--accent-softer);
	}
	.option:has(input:checked) {
		border-color: var(--accent);
		background: var(--accent-soft);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.option input {
		accent-color: var(--accent);
		width: 16px;
		height: 16px;
		margin: 0;
	}
	.error {
		margin: 10px 0 0;
		padding: 6px 10px;
		border-radius: var(--radius-sm);
		background: var(--danger-soft);
		color: var(--danger);
		font-size: 12.5px;
	}
	.actions {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-top: 22px;
	}
</style>
