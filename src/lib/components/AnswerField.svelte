<script lang="ts">
	import { normalizeAnswer } from '#lib/core/play.ts';
	import type { NodeDef, Scalar, Value } from '#lib/core/types.ts';
	import HelpTip from './HelpTip.svelte';

	/**
	 * 一画面で答えるときの 1 問。選ぶ設問は選んだ瞬間に、
	 * 書く設問(テキスト・数値・日付)は入力欄を離れたとき(Enter でも)に回答が決まる。
	 */
	let {
		node,
		no,
		value,
		error,
		waiting,
		onchange
	}: {
		node: NodeDef;
		/** 画面上の通し番号(1 始まり) */
		no: number;
		value: Value | undefined;
		/** 入力チェックに通らなかったときのメッセージ */
		error: string | null;
		/** まだ答えが決まっていない(ここで止まっている)設問 */
		waiting: boolean;
		onchange: (value: Value) => void;
	} = $props();

	const inputId = $derived(`answer-${node.id}`);
	const name = $derived(`q-${node.id}`);
	const multi = $derived(Array.isArray(value) ? value : []);

	function toggle(v: Scalar, on: boolean) {
		const picked = on ? [...multi, v] : multi.filter((x) => x !== v);
		// 選んだ順ではなく options の順で記録する
		onchange(normalizeAnswer((node.options ?? []).map((o) => o.value).filter((x) => picked.includes(x))));
	}
	function commit(el: HTMLInputElement) {
		if (node.answer === 'number') {
			onchange(el.value === '' ? null : normalizeAnswer(el.valueAsNumber));
		} else {
			onchange(normalizeAnswer(el.value.trim()));
		}
	}
	/** Enter で入力欄を離れ、回答を決める(change が起きる) */
	function enter(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.isComposing) {
			e.preventDefault();
			(e.currentTarget as HTMLInputElement).blur();
		}
	}
</script>

<div class="field-card" class:waiting class:invalid={!!error} data-question={node.id}>
	<div class="question-row">
		<span class="no">{no}</span>
		<label class="question" for={inputId}>{node.label ?? node.id}</label>
		{#if node.help}<HelpTip text={node.help} label="この質問のヘルプ" />{/if}
		<span class="req" class:optional={!node.required}>{node.required ? '必須' : '任意'}</span>
	</div>
	{#if node.description}<p class="desc">{node.description}</p>{/if}

	<div class="input">
		{#if node.answer === 'number' || node.answer === 'date' || node.answer === 'text' || !node.answer}
			<input
				id={inputId}
				class="field"
				type={node.answer === 'number' ? 'number' : node.answer === 'date' ? 'date' : 'text'}
				step="any"
				value={value ?? ''}
				onchange={(e) => commit(e.currentTarget)}
				onkeydown={enter}
			/>
			{#if waiting && node.answer !== 'date'}<span class="enter-hint">入力したら Enter か、欄の外をクリック</span>{/if}
		{:else if node.answer === 'boolean'}
			<div class="yesno">
				{#each [true, false] as b (b)}
					<label class="option">
						<input type="radio" {name} checked={value === b} onchange={() => onchange(b)} />
						{b ? 'はい' : 'いいえ'}
					</label>
				{/each}
			</div>
		{:else if node.answer === 'select'}
			{#each node.options ?? [] as o (o.value)}
				<label class="option">
					<input type="radio" {name} checked={value === o.value} onchange={() => onchange(o.value)} />
					<span class="option-label">{o.label}</span>
					{#if o.help}<HelpTip text={o.help} label="「{o.label}」のヘルプ" />{/if}
				</label>
			{/each}
		{:else if node.answer === 'multi_select'}
			<span class="multi-hint">いくつでも選べます</span>
			{#each node.options ?? [] as o (o.value)}
				<label class="option">
					<input
						type="checkbox"
						checked={multi.includes(o.value)}
						onchange={(e) => toggle(o.value, e.currentTarget.checked)}
					/>
					<span class="option-label">{o.label}</span>
					{#if o.help}<HelpTip text={o.help} label="「{o.label}」のヘルプ" />{/if}
				</label>
			{/each}
		{/if}
	</div>

	{#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
	.field-card {
		padding: 16px 18px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--surface);
		box-shadow: var(--shadow-sm);
		transition:
			border-color 0.15s,
			box-shadow 0.15s;
	}
	/* ここで止まっている設問を目立たせる */
	.field-card.waiting {
		border-color: var(--accent-line-strong);
		box-shadow:
			0 0 0 3px var(--accent-soft),
			var(--shadow-sm);
	}
	.field-card.invalid {
		border-color: var(--danger);
	}
	.question-row {
		display: flex;
		align-items: flex-start;
		gap: 8px;
	}
	.question-row :global(.help) {
		margin-top: 2px;
	}
	.no {
		display: grid;
		flex: none;
		place-items: center;
		min-width: 22px;
		height: 22px;
		padding: 0 5px;
		border-radius: 999px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 11.5px;
		font-weight: 700;
	}
	.question {
		font-size: 15px;
		font-weight: 700;
		line-height: 1.5;
		text-wrap: pretty;
	}
	.req {
		flex: none;
		margin-left: auto;
		padding-top: 3px;
		color: var(--accent);
		font-size: 11px;
	}
	.req.optional {
		color: var(--muted);
	}
	.desc {
		margin: 4px 0 0 30px;
		color: var(--text-2);
		font-size: 12.5px;
		line-height: 1.6;
	}
	.input {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin: 12px 0 0 30px;
	}
	.input > .field {
		height: 38px;
		padding: 0 12px;
		font-size: 14px;
	}
	.enter-hint,
	.multi-hint {
		color: var(--muted);
		font-size: 11px;
	}
	.yesno {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}
	.option {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 38px;
		padding: 6px 12px;
		border: 1px solid var(--line-strong);
		border-radius: 9px;
		font-size: 13.5px;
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
		width: 15px;
		height: 15px;
		margin: 0;
	}
	.option-label {
		flex: 1;
	}
	.error {
		margin: 10px 0 0 30px;
		padding: 6px 10px;
		border-radius: var(--radius-sm);
		background: var(--danger-soft);
		color: var(--danger);
		font-size: 12.5px;
	}
</style>
