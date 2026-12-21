<script lang="ts" module>
	import type { AnswerType, Option, ParamType } from '#lib/core/types.ts';

	export interface Variable {
		/** 式に書く名前(`age` や `::region`) */
		ref: string;
		label?: string;
		type: AnswerType | ParamType;
		options?: Option[];
	}
</script>

<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Plus from '@lucide/svelte/icons/plus';
	import Wand from '@lucide/svelte/icons/wand-sparkles';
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

	const OP_LABEL: Record<CmpOp, string> = {
		'==': 'と等しい',
		'!=': 'と等しくない',
		'>': 'より大きい',
		'>=': '以上',
		'<': 'より小さい',
		'<=': '以下',
		contains: 'を含む'
	};

	// 親が when ごとに key を付けて作り直すので、初期値として読むだけでよい
	let text = $state(untrack(() => edge.when ?? ''));
	let showBuilder = $state(false);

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

	/** かんたん設定の入力値を式のリテラルにする */
	function literal(): string {
		const v = variable;
		if (!v) return '""';
		if (v.type === 'number') return value.trim() === '' || Number.isNaN(Number(value)) ? '0' : value.trim();
		if (v.type === 'boolean') return value === 'false' ? 'false' : 'true';
		const opt = v.options?.find((o) => String(o.value) === value);
		return typeof opt?.value === 'number' ? String(opt.value) : JSON.stringify(value);
	}

	/** 今の条件があれば「かつ」でつなげて足す。|| や「? :」を含む式は括弧でくくって意味を保つ */
	function addCondition(cond: string): string {
		const cur = text.trim();
		if (!cur) return cond;
		return `${/\|\||\?/.test(cur) ? `(${cur})` : cur} && ${cond}`;
	}

	const commit = (when: string) => {
		if (when.trim() && when.trim() !== edge.when) onwhen(edge.index, when.trim());
	};
</script>

<div class="case">
	<div class="title">
		<span class="badge" class:else={edge.isElse}>{edge.isElse ? 'else' : order}</span>
		<ArrowDown size={13} />
		<code>{edge.to}</code>
		{#if !edge.isElse}
			<button class="btn ghost mini" onclick={() => commit('else')} title="この道を「それ以外すべて」にする">
				それ以外にする
			</button>
		{/if}
	</div>

	{#if edge.isElse}
		<p class="else-note">上のどれにも当てはまらなかったとき、ここへ進みます。</p>
	{:else}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				commit(text);
			}}
		>
			<input
				class="field mono"
				aria-label="条件式"
				spellcheck="false"
				placeholder="age > 3"
				bind:value={text}
				onblur={() => commit(text)}
			/>
			{#if variables.length}
				<button
					type="button"
					class="btn icon builder-toggle"
					class:active={showBuilder}
					onclick={() => (showBuilder = !showBuilder)}
					aria-expanded={showBuilder}
					title="かんたん設定で条件を作る"
					aria-label="かんたん設定で条件を作る"
				>
					<Wand size={14} />
				</button>
			{/if}
		</form>
	{/if}

	<!-- else は「それ以外すべて」なので条件は作らない -->
	{#if !edge.isElse && variables.length}
		{#if showBuilder}
			<div class="builder">
				<select class="field" aria-label="変数" value={ref} onchange={(e) => pickVariable(e.currentTarget.value)}>
					{#each variables as v (v.ref)}
						<option value={v.ref}>{v.ref}{v.label ? `(${v.label})` : ''}</option>
					{/each}
				</select>
				<div class="line">
					{#if variable?.type === 'boolean'}
						<select class="field" aria-label="値" bind:value>
							<option value="true">はい</option>
							<option value="false">いいえ</option>
						</select>
					{:else if variable?.options}
						<select class="field" aria-label="値" bind:value>
							{#each variable.options as o (o.value)}
								<option value={String(o.value)}>{o.label}</option>
							{/each}
						</select>
					{:else}
						<input
							class="field"
							aria-label="値"
							type={variable?.type === 'number' ? 'number' : variable?.type === 'date' ? 'date' : 'text'}
							placeholder="値"
							{value}
							oninput={(e) => (value = e.currentTarget.value)}
						/>
					{/if}
					<select class="field op" aria-label="演算子" bind:value={op}>
						{#each CMP_OPS as o (o)}
							<option value={o}>{OP_LABEL[o]}</option>
						{/each}
					</select>
				</div>
				<button
					class="btn soft add"
					onclick={() => commit(addCondition(`${ref} ${op} ${literal()}`))}
					title={text.trim() ? '今の条件に「かつ」で足す' : 'この条件にする'}
				>
					<Plus size={14} />{text.trim() ? 'かつ で追加' : '追加'}
				</button>
			</div>
		{/if}
	{/if}
</div>

<style>
	.case {
		margin-top: 12px;
		padding: 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface-2);
	}
	.title {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-bottom: 8px;
		color: var(--muted);
	}
	.title code {
		color: var(--text);
		font-weight: 600;
	}
	.badge {
		display: grid;
		place-items: center;
		min-width: 20px;
		height: 20px;
		padding: 0 5px;
		border-radius: 999px;
		background: var(--amber);
		color: #fff;
		font-family: var(--mono);
		font-size: 11px;
		font-weight: 600;
	}
	.badge.else {
		background: #9aa3b2;
	}
	.mini {
		height: 24px;
		margin-left: auto;
		padding: 0 8px;
		font-size: 11.5px;
	}
	.else-note {
		margin: 0;
		color: var(--text-2);
		font-size: 12px;
	}
	form {
		display: flex;
		gap: 4px;
	}
	form .field {
		flex: 1;
		min-width: 0;
	}
	.builder-toggle {
		flex: none;
		width: 30px;
		height: 30px;
		border: 1px solid var(--line);
		background: var(--surface);
		color: var(--accent);
	}
	.builder-toggle:hover,
	.builder-toggle.active {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.builder {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-top: 8px;
		padding: 10px;
		border: 1px solid var(--accent-line);
		border-radius: var(--radius-sm);
		background: var(--accent-softer);
	}
	.line {
		display: flex;
		gap: 6px;
	}
	.line .field {
		flex: 1;
		min-width: 0;
	}
	.line .op {
		flex: none;
		width: 118px;
	}
	.builder .add {
		align-self: flex-end;
		gap: 4px;
	}
</style>
