<script lang="ts" module>
	import type { AnswerType, Option, ParamType } from '#lib/core/types.ts';

	export interface Variable {
		/** 式に書く名前(`age` や `::region`) */
		ref: string;
		type: AnswerType | ParamType;
		options?: Option[];
	}
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { CMP_OPS, type CmpOp } from '#lib/core/expr.ts';
	import type { EdgeDef } from '#lib/core/types.ts';

	let {
		edge,
		order,
		variables,
		onwhen
	}: {
		edge: EdgeDef;
		order: number;
		variables: Variable[];
		onwhen: (edgeIndex: number, when: string) => void;
	} = $props();

	// 親が when ごとに key を付けて作り直すので、初期値として読むだけでよい
	let text = $state(untrack(() => edge.when ?? ''));

	const defaultOp = (v?: Variable): CmpOp => (v?.type === 'multi_select' ? 'contains' : '==');
	const defaultValue = (v?: Variable) =>
		v?.type === 'boolean' ? 'true' : v?.options?.length ? String(v.options[0].value) : '';

	const first = untrack(() => variables[0]);
	let ref = $state(first?.ref ?? '');
	let op = $state(defaultOp(first));
	let value = $state(defaultValue(first));
	const variable = $derived(variables.find((v) => v.ref === ref));

	function pickVariable(next: string) {
		ref = next;
		const v = variables.find((x) => x.ref === next);
		op = defaultOp(v);
		value = defaultValue(v);
	}

	/** ビルダーの入力値を式のリテラルにする */
	function literal(): string {
		const v = variable;
		if (!v) return '""';
		if (v.type === 'number') return value.trim() === '' || Number.isNaN(Number(value)) ? '0' : value.trim();
		if (v.type === 'boolean') return value === 'false' ? 'false' : 'true';
		const opt = v.options?.find((o) => String(o.value) === value);
		return typeof opt?.value === 'number' ? String(opt.value) : JSON.stringify(value);
	}

	const commit = (when: string) => {
		if (when.trim() && when.trim() !== edge.when) onwhen(edge.index, when.trim());
	};
</script>

<div class="case">
	<div class="title">{order}) <span class="arrow">→</span> <code>{edge.to}</code></div>
	<form
		class="row"
		onsubmit={(e) => {
			e.preventDefault();
			commit(text);
		}}
	>
		<input
			class="when"
			aria-label="条件式"
			spellcheck="false"
			placeholder="age > 3"
			bind:value={text}
			onblur={() => commit(text)}
		/>
		<button type="button" onclick={() => commit('else')} disabled={edge.isElse}>else</button>
	</form>
	{#if variables.length}
		<div class="row builder">
			<select aria-label="変数" value={ref} onchange={(e) => pickVariable(e.currentTarget.value)}>
				{#each variables as v (v.ref)}
					<option value={v.ref}>{v.ref}</option>
				{/each}
			</select>
			<select aria-label="演算子" bind:value={op}>
				{#each CMP_OPS as o (o)}
					<option value={o}>{o}</option>
				{/each}
			</select>
			{#if variable?.type === 'boolean'}
				<select aria-label="値" bind:value>
					<option value="true">true</option>
					<option value="false">false</option>
				</select>
			{:else if variable?.options}
				<select aria-label="値" bind:value>
					{#each variable.options as o (o.value)}
						<option value={String(o.value)}>{o.label}</option>
					{/each}
				</select>
			{:else}
				<input
					aria-label="値"
					type={variable?.type === 'number' ? 'number' : variable?.type === 'date' ? 'date' : 'text'}
					placeholder="値"
					{value}
					oninput={(e) => (value = e.currentTarget.value)}
				/>
			{/if}
			<button type="button" onclick={() => commit(`${ref} ${op} ${literal()}`)}>セット</button>
		</div>
	{/if}
</div>

<style>
	.case {
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px solid var(--line);
	}
	.title {
		margin-bottom: 4px;
		font-weight: 600;
	}
	.arrow {
		color: var(--muted);
	}
	.row {
		display: flex;
		gap: 4px;
	}
	.builder {
		margin-top: 4px;
	}
	.when {
		flex: 1;
		min-width: 0;
		font-family: var(--mono);
	}
	.builder select,
	.builder input {
		flex: 1;
		min-width: 0;
	}
	.builder select:nth-child(2) {
		flex: none;
	}
</style>
