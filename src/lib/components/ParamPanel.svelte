<script lang="ts">
	import PanelLeftClose from '@lucide/svelte/icons/panel-left-close';
	import Plus from '@lucide/svelte/icons/plus';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import ScanSearch from '@lucide/svelte/icons/scan-search';
	import Variable from '@lucide/svelte/icons/variable';
	import { paramUsage, refUsers, UID_RE, VERSION_RE, type NamedRef } from '#lib/core/schema.ts';
	import FindButton from './FindButton.svelte';
	import UsageList from './UsageList.svelte';
	import type { ParamDef, Schema } from '#lib/core/types.ts';
	import type { ParamFields } from '#lib/core/yaml-edit.ts';
	import { PARAM_LABEL } from '#lib/labels.ts';
	import ParamItem from './ParamItem.svelte';

	let {
		schema,
		onfield,
		onrename,
		onadd,
		onupdate,
		onremove,
		spotlight,
		onspot,
		onpick,
		oncollapse
	}: {
		schema: Schema;
		onfield: (key: 'title' | 'version' | 'strict', value: string | boolean | null) => void;
		onrename: (id: string) => void;
		onadd: (f: ParamFields) => void;
		onupdate: (oldName: string, f: ParamFields) => void;
		onremove: (name: string) => void;
		/** 図で注目中の変数・パラメーター */
		spotlight: NamedRef | null;
		/** 注目する(同じものをもう一度押すと解除) */
		onspot: (target: NamedRef) => void;
		/** 一覧のノードを選んだとき */
		onpick: (id: string) => void;
		/** パネルを畳む。渡されたときだけボタンを出す */
		oncollapse?: () => void;
	} = $props();

	const isSpot = (kind: NamedRef['kind'], name: string) =>
		spotlight?.kind === kind && spotlight.name === name;

	let open = $state<string | null>(null);

	const nodeIds = $derived(new Set(schema.nodes.map((n) => n.id)));
	const paramNames = $derived(new Set(schema.params.map((p) => p.name)));

	/** 名前の問題。問題なければ null */
	function nameProblem(name: string, current: string | null): string | null {
		if (!UID_RE.test(name)) return '英小文字で始まる a-z, 0-9, _ の名前にしてください';
		if (name !== current && paramNames.has(name)) return '同じ名前のパラメーターがあります';
		if (nodeIds.has(name)) return '同じ id のノードがあります';
		return null;
	}

	function add() {
		let n = 1;
		while (paramNames.has(`param${n}`) || nodeIds.has(`param${n}`)) n++;
		const name = `param${n}`;
		onadd({ name, type: 'text', default: null });
		open = name;
	}

	// --- グラフ設定(入力中は手元の値を使い、確定したらYAMLへ)
	let idDraft = $state<string | null>(null);
	let versionDraft = $state<string | null>(null);
	const idBad = $derived(idDraft !== null && !UID_RE.test(idDraft));
	const versionBad = $derived(versionDraft !== null && !VERSION_RE.test(versionDraft));

	function commitId() {
		if (idDraft !== null && !idBad && idDraft !== schema.id) onrename(idDraft);
		idDraft = null;
	}
	function commitVersion() {
		if (versionDraft !== null && !versionBad && versionDraft !== schema.version) {
			onfield('version', versionDraft);
		}
		versionDraft = null;
	}
	const enter = (e: KeyboardEvent) => {
		if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
		if (e.key === 'Escape') {
			idDraft = versionDraft = null;
			(e.currentTarget as HTMLInputElement).blur();
		}
	};
	const update = (p: ParamDef) => (f: ParamFields) => {
		onupdate(p.name, f);
		if (f.name !== p.name && open === p.name) open = f.name;
	};
</script>

<aside class="panel glass">
	<div class="panel-head">
		<SlidersHorizontal size={15} strokeWidth={2} />
		<h2 class="panel-title">グラフ</h2>
		{#if oncollapse}
			<button class="btn ghost icon collapse" onclick={oncollapse} title="グラフパネルを畳む" aria-label="グラフパネルを畳む">
				<PanelLeftClose size={15} />
			</button>
		{/if}
	</div>

	<div class="scroll">
		<section class="section">
			<h3 class="section-title">グラフ設定</h3>
			<label class="row">
				<span>タイトル</span>
				<input
					class="field"
					value={schema.title ?? ''}
					placeholder="(なし)"
					onchange={(e) => onfield('title', e.currentTarget.value.trim() || null)}
					onkeydown={enter}
				/>
			</label>
			<label class="row">
				<span>グラフ名</span>
				<input
					class="field mono"
					class:invalid={idBad}
					value={idDraft ?? schema.id}
					oninput={(e) => (idDraft = e.currentTarget.value.trim())}
					onblur={commitId}
					onkeydown={enter}
				/>
			</label>
			{#if idBad}<p class="err">英小文字で始まる a-z, 0-9, _ の名前にしてください</p>{/if}
			<label class="row">
				<span>バージョン</span>
				<input
					class="field mono"
					class:invalid={versionBad}
					value={versionDraft ?? schema.version}
					oninput={(e) => (versionDraft = e.currentTarget.value.trim())}
					onblur={commitVersion}
					onkeydown={enter}
				/>
			</label>
			{#if versionBad}<p class="err">英数字と「.」だけで書いてください(例: 1.2.0)</p>{/if}
			<label class="row switch-row" title="オンにすると、必ず通る設問しか分岐の条件に使えなくなります">
				<span>厳密チェック</span>
				<input
					type="checkbox"
					class="switch"
					checked={schema.strict}
					onchange={(e) => onfield('strict', e.currentTarget.checked || null)}
				/>
			</label>
		</section>

		<section class="section">
			<div class="section-head">
				<h3 class="section-title">パラメーター</h3>
				<span class="count">{schema.params.length}</span>
				<button class="btn icon ghost add" onclick={add} title="パラメーターを追加" aria-label="パラメーターを追加">
					<Plus size={16} />
				</button>
			</div>
			<p class="hint">
				回答者ごとに変えられる値です。分岐の条件で <code>::名前</code> と書いて使います。
			</p>

			<ul class="params">
				{#each schema.params as p (p.name)}
					<ParamItem
						param={p}
						usage={paramUsage(schema, p.name)}
						open={open === p.name}
						ontoggle={() => (open = open === p.name ? null : p.name)}
						onupdate={update(p)}
						onremove={() => onremove(p.name)}
						{nameProblem}
						{schema}
						users={refUsers(schema, { kind: 'param', name: p.name })}
						spotted={isSpot('param', p.name)}
						onspot={() => onspot({ kind: 'param', name: p.name })}
						{onpick}
					/>
				{:else}
					<li class="empty">
						<Variable size={18} strokeWidth={1.6} />
						<span>まだありません</span>
						<button class="btn soft" onclick={add}><Plus size={14} />追加する</button>
					</li>
				{/each}
			</ul>

			{#if schema.vars.length}
				<h3 class="section-title vars-title">変数</h3>
				<p class="hint">
					グラフの中だけで使う数です。加算ノードを通ると増え、分岐や割り込みの条件で <code>$名前</code> と書いて使います。
					<span class="find-hint"><ScanSearch size={12} />を押すと、使っているノードを図で探せます。</span>
				</p>
				<ul class="vars">
					{#each schema.vars as v (v.name)}
						{@const users = refUsers(schema, { kind: 'var', name: v.name })}
						<li class:spotted={isSpot('var', v.name)}>
							<div class="var-head">
								<code>${v.name}</code>
								<span class="var-label">{v.label ?? ''}</span>
								<span class="var-default">初期値 {v.default}</span>
								<FindButton
									count={users.writes.length + users.reads.length}
									active={isSpot('var', v.name)}
									onclick={() => onspot({ kind: 'var', name: v.name })}
								/>
							</div>
							{#if isSpot('var', v.name)}
								<UsageList {schema} {users} {onpick} />
							{/if}
						</li>
					{/each}
				</ul>
			{/if}

			<div class="legend">
				{#each Object.entries(PARAM_LABEL) as [type, label] (type)}
					<span><i class="pin {type}"></i>{label}</span>
				{/each}
			</div>
		</section>
	</div>
</aside>

<style>
	.collapse {
		width: 28px;
		height: 28px;
		margin-left: auto;
		color: var(--muted);
	}
	.panel {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		border-right: 1px solid var(--glass-line);
	}
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.section {
		padding: 14px;
		border-bottom: 1px solid var(--line);
	}
	.section-title {
		margin-bottom: 10px;
	}
	.section-head {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-bottom: 4px;
	}
	.section-head .section-title {
		margin: 0;
	}
	.count {
		color: var(--muted);
		font-size: 11.5px;
	}
	.add {
		margin-left: auto;
		color: var(--accent);
	}
	.hint {
		margin: 0 0 10px;
		line-height: 1.6;
	}
	.row {
		display: grid;
		grid-template-columns: 76px 1fr;
		align-items: center;
		gap: 8px;
		margin-top: 8px;
		color: var(--text-2);
		font-size: 12px;
	}
	.switch-row {
		grid-template-columns: 1fr auto;
		margin-top: 12px;
		cursor: pointer;
	}
	.err {
		margin: 4px 0 0 84px;
		color: var(--danger);
		font-size: 11.5px;
	}
	.vars-title {
		margin: 18px 0 4px;
	}
	.vars {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin: 0 0 10px;
		padding: 0;
		list-style: none;
	}
	.vars li {
		border: 1px solid var(--line);
		border-radius: 8px;
		font-size: 12px;
	}
	.vars li.spotted {
		border-color: #0e7490;
		box-shadow: 0 0 0 3px rgb(14 116 144 / 0.15);
	}
	.var-head {
		display: grid;
		grid-template-columns: auto 1fr auto auto;
		align-items: center;
		gap: 8px;
		padding: 6px 8px 6px 10px;
	}
	.find-hint {
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}
	.vars code {
		color: #0e7490;
		font-weight: 600;
	}
	.var-label {
		overflow: hidden;
		color: var(--text-2);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.var-default {
		color: var(--muted);
		font-size: 11px;
	}
	.params {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		padding: 18px 10px;
		border: 1px dashed var(--line-strong);
		border-radius: var(--radius);
		color: var(--muted);
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		margin-top: 12px;
		color: var(--muted);
		font-size: 11px;
	}
	.legend span {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.pin {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		border: 2px solid currentColor;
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
</style>
