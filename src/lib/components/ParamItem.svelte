<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import type { RefUsers } from '#lib/core/schema.ts';
	import type { ParamDef, ParamType, Scalar, Schema } from '#lib/core/types.ts';
	import FindButton from './FindButton.svelte';
	import UsageList from './UsageList.svelte';
	import type { ParamFields } from '#lib/core/yaml-edit.ts';
	import { PARAM_LABEL } from '#lib/labels.ts';

	let {
		param,
		open,
		ontoggle,
		onupdate,
		onremove,
		nameProblem,
		schema,
		users,
		spotted,
		onspot,
		onpick
	}: {
		param: ParamDef;
		open: boolean;
		ontoggle: () => void;
		onupdate: (f: ParamFields) => void;
		onremove: () => void;
		nameProblem: (name: string, current: string) => string | null;
		schema: Schema;
		/** このパラメーターを使っているノード */
		users: RefUsers;
		/** 図で注目中か */
		spotted: boolean;
		onspot: () => void;
		onpick: (id: string) => void;
	} = $props();

	/** このパラメーターを使っているノードの数(分岐・割り込みの条件、加算の式、判定の文) */
	const usage = $derived(users.reads.length);

	const fields = (patch: Partial<ParamFields>): ParamFields => ({
		name: param.name,
		type: param.type,
		label: param.label,
		default: param.default,
		...patch
	});

	// 名前は入力中は手元に持ち、確定(Enter / フォーカスを外す)で反映する
	let nameDraft = $state<string | null>(null);
	const nameError = $derived(nameDraft === null ? null : nameProblem(nameDraft, param.name));
	function commitName() {
		if (nameDraft !== null && !nameError && nameDraft !== param.name) onupdate(fields({ name: nameDraft }));
		nameDraft = null;
	}

	/** 型を変えたときに既定値をできるだけ引き継ぐ */
	function convert(v: Scalar | null, to: ParamType): Scalar | null {
		if (v === null) return to === 'boolean' ? false : null;
		if (to === 'text') return String(v);
		if (to === 'number') {
			const n = Number(v);
			return typeof v !== 'boolean' && String(v).trim() !== '' && Number.isFinite(n) ? n : null;
		}
		return v === true || v === 'true';
	}

	const keys = (e: KeyboardEvent) => {
		const el = e.currentTarget as HTMLInputElement;
		if (e.key === 'Enter') el.blur();
		if (e.key === 'Escape') {
			nameDraft = null;
			el.blur();
		}
	};

	function remove() {
		if (usage > 0 && !confirm(`「${param.name}」は ${usage} か所で使われています。削除しますか?`)) return;
		onremove();
	}
</script>

<li class="item" class:open class:spotted>
	<div class="head">
	<button class="summary" onclick={ontoggle} aria-expanded={open}>
		<i class="pin {param.type}" title={PARAM_LABEL[param.type]}></i>
		<span class="names">
			<code class="name">{param.name}</code>
			{#if param.label}<span class="label">{param.label}</span>{/if}
		</span>
		<span class="value" title="既定値">
			{param.default === null ? '—' : param.type === 'boolean' ? (param.default ? 'はい' : 'いいえ') : param.default}
		</span>
		<span class="chev"><ChevronRight size={14} /></span>
	</button>
	<FindButton count={users.writes.length + users.reads.length} active={spotted} onclick={onspot} />
	</div>
	{#if spotted}
		<UsageList {schema} {users} {onpick} />
	{/if}

	{#if open}
		<div class="details">
			<label class="row">
				<span>名前</span>
				<input
					class="field mono"
					class:invalid={nameError}
					value={nameDraft ?? param.name}
					oninput={(e) => (nameDraft = e.currentTarget.value.trim())}
					onblur={commitName}
					onkeydown={keys}
				/>
			</label>
			{#if nameError}<p class="err">{nameError}</p>{/if}

			<label class="row">
				<span>表示名</span>
				<input
					class="field"
					value={param.label ?? ''}
					placeholder="開始画面に出る名前"
					onchange={(e) => onupdate(fields({ label: e.currentTarget.value.trim() || undefined }))}
					onkeydown={keys}
				/>
			</label>

			<div class="row stack">
				<span>型</span>
				<div class="segmented" role="group" aria-label="型">
					{#each Object.entries(PARAM_LABEL) as [type, label] (type)}
						<button
							aria-pressed={param.type === type}
							onclick={() =>
								onupdate(fields({ type: type as ParamType, default: convert(param.default, type as ParamType) }))}
						>
							<i class="pin {type}"></i>{label}
						</button>
					{/each}
				</div>
			</div>

			<label class="row">
				<span>既定値</span>
				{#if param.type === 'boolean'}
					<span class="bool">
						<input
							type="checkbox"
							class="switch"
							checked={param.default === true}
							onchange={(e) => onupdate(fields({ default: e.currentTarget.checked }))}
						/>
						{param.default ? 'はい' : 'いいえ'}
					</span>
				{:else}
					<input
						class="field"
						type={param.type === 'number' ? 'number' : 'text'}
						step="any"
						value={param.default ?? ''}
						placeholder="(なし)"
						onchange={(e) => {
							const s = e.currentTarget.value;
							const v = s === '' ? null : param.type === 'number' ? Number(s) : s;
							onupdate(fields({ default: typeof v === 'number' && !Number.isFinite(v) ? null : v }));
						}}
						onkeydown={keys}
					/>
				{/if}
			</label>

			<div class="foot">
				<span class="usage">
					{usage ? `${usage} か所で使用中` : 'まだどこでも使われていません'}
				</span>
				<button class="btn ghost danger" onclick={remove}><Trash2 size={14} />削除</button>
			</div>
		</div>
	{/if}
</li>

<style>
	.item {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
		transition:
			border-color 0.12s,
			box-shadow 0.12s;
	}
	.item:hover {
		border-color: var(--line-strong);
	}
	.item.open {
		border-color: var(--accent-line-strong);
		box-shadow: 0 0 0 3px var(--accent-softer);
	}
	.item.spotted {
		border-color: var(--teal);
		box-shadow: 0 0 0 3px rgb(14 116 144 / 0.15);
	}
	.head {
		display: flex;
		align-items: center;
		padding-right: 8px;
	}
	.summary {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 8px;
		min-width: 0;
		padding: 8px 10px;
		border: none;
		border-radius: var(--radius);
		background: none;
		text-align: left;
		cursor: pointer;
	}
	.names {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
		line-height: 1.3;
	}
	.name {
		font-size: 12.5px;
		font-weight: 600;
	}
	.label,
	.value {
		overflow: hidden;
		color: var(--muted);
		font-size: 11.5px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.value {
		max-width: 70px;
		font-family: var(--mono);
	}
	.chev {
		display: flex;
		color: var(--muted);
		transition: transform 0.15s;
	}
	.open .chev {
		transform: rotate(90deg);
	}
	.pin {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		border: 2.5px solid currentColor;
	}
	.pin.text {
		color: var(--pin-text);
	}
	.pin.number {
		color: var(--pin-number);
	}
	.pin.boolean {
		color: var(--pin-boolean);
	}
	.details {
		padding: 2px 10px 10px;
		border-top: 1px solid var(--line);
	}
	.row {
		display: grid;
		grid-template-columns: 52px 1fr;
		align-items: center;
		gap: 8px;
		margin-top: 8px;
		color: var(--text-2);
		font-size: 12px;
	}
	.row.stack {
		grid-template-columns: 1fr;
		gap: 4px;
	}
	.segmented {
		display: flex;
	}
	.segmented button {
		display: inline-flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		gap: 5px;
		padding: 0 6px;
		font-size: 11.5px;
		white-space: nowrap;
	}
	.segmented .pin {
		width: 8px;
		height: 8px;
		border-width: 2px;
	}
	.segmented button[aria-pressed='true'] .pin {
		background: #fff;
	}
	.bool {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.err {
		margin: 4px 0 0 60px;
		color: var(--danger);
		font-size: 11.5px;
	}
	.foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-top: 10px;
	}
	.usage {
		color: var(--muted);
		font-size: 11.5px;
	}
	.foot .btn {
		height: 26px;
		padding: 0 8px;
	}
</style>
