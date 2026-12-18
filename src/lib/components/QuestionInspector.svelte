<!-- 質問ノードのエディタ。分岐エディタと同じく、ノードを選ぶと図の右上に開く -->
<script lang="ts">
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import X from '@lucide/svelte/icons/x';
	import { collectRefs } from '#lib/core/expr.ts';
	import { uidProblem } from '#lib/core/schema.ts';
	import type { AnswerType, NodeDef, Option, Schema } from '#lib/core/types.ts';
	import type { NodeField } from '#lib/core/yaml-edit.ts';
	import { ANSWER_LABEL, nodeKind } from '#lib/labels.ts';

	let {
		schema,
		node,
		onfield,
		onoptions,
		onrename,
		onclose,
		open = true,
		ontoggle
	}: {
		schema: Schema;
		node: NodeDef;
		onfield: (id: string, key: NodeField, value: string | boolean | null) => void;
		onoptions: (id: string, options: Option[] | null) => void;
		onrename: (oldId: string, newId: string) => void;
		onclose: () => void;
		/** 中身を出すか。false なら見出しだけ */
		open?: boolean;
		ontoggle?: () => void;
	} = $props();

	const kind = $derived(nodeKind(node));
	const hasOptions = (a: AnswerType | undefined) => a === 'select' || a === 'multi_select';
	const answer = $derived(node.answer ?? 'text');

	// この質問の回答を条件で使っている分岐(uid を変えると書き換わる)
	const usedBy = $derived(
		schema.edges.filter(
			(e) => e.expr && collectRefs(e.expr).some((r) => r.kind === 'bare' && r.name === node.id)
		).length
	);

	// --- uid: 入力中は手元に持ち、確定で反映
	let idDraft = $state<string | null>(null);
	const idError = $derived.by(() => {
		const v = idDraft;
		if (v === null || v === node.id) return null;
		if (schema.nodes.some((n) => n.id === v)) return '同じ uid のノードがあります';
		// 同じ名前にすると、条件式の中のその名前がパラメーターではなくこの質問を指すようになってしまう
		if (schema.params.some((p) => p.name === v)) return '同じ名前のパラメーターがあります';
		return uidProblem(v);
	});
	function commitId() {
		if (idDraft !== null && !idError && idDraft !== node.id) onrename(node.id, idDraft);
		idDraft = null;
	}
	// 別のノードに切り替わったら書きかけの uid は捨てる
	$effect(() => {
		void node.id;
		idDraft = null;
	});

	const keys = (e: KeyboardEvent) => {
		const el = e.currentTarget as HTMLInputElement;
		if (e.key === 'Enter' && el.tagName === 'INPUT') el.blur();
		if (e.key === 'Escape') {
			idDraft = null;
			el.blur();
		}
	};

	function setAnswer(a: AnswerType) {
		if (a === answer) return;
		onfield(node.id, 'answer', a);
		if (hasOptions(a) && !node.options?.length) {
			onoptions(node.id, [
				{ value: 'option1', label: '選択肢1' },
				{ value: 'option2', label: '選択肢2' }
			]);
		} else if (!hasOptions(a) && node.options) {
			onoptions(node.id, null);
		}
	}

	// --- 選択肢
	const options = $derived(node.options ?? []);
	function writeOptions(next: Option[]) {
		onoptions(node.id, next);
	}
	function editOption(i: number, patch: Partial<Option>) {
		writeOptions(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
	}
	function move(i: number, d: number) {
		const next = [...options];
		const [o] = next.splice(i, 1);
		next.splice(i + d, 0, o);
		writeOptions(next);
	}
	function addOption() {
		const used = new Set(options.map((o) => String(o.value)));
		let n = options.length + 1;
		while (used.has(`option${n}`)) n++;
		writeOptions([...options, { value: `option${n}`, label: `選択肢${n}` }]);
	}
	/** 値は元が数値なら数値のまま。空にはしない */
	function parseValue(o: Option, raw: string): string | number | null {
		const s = raw.trim();
		if (!s) return null;
		if (typeof o.value === 'number') {
			const n = Number(s);
			return Number.isFinite(n) ? n : s;
		}
		return s;
	}
</script>

<div class="inspector">
	<div class="head">
		<span class="icon"><kind.icon size={15} /></span>
		<div>
			<h3>質問を編集</h3>
			<p class="hint">変更はそのままスキーマYAMLに書き込まれます</p>
		</div>
		{#if ontoggle}
			<button class="btn icon ghost fold" class:open onclick={ontoggle} aria-expanded={open} aria-label={open ? 'たたむ' : '広げる'} title={open ? 'たたむ' : '広げる'}>
				<ChevronDown size={16} />
			</button>
		{/if}
		<button class="btn icon ghost" onclick={onclose} aria-label="閉じる"><X size={16} /></button>
	</div>
	{#if open}

	<label class="row">
		<span>質問文</span>
		<textarea
			class="field"
			rows="2"
			value={node.label ?? ''}
			placeholder="例: 従業員は何人いますか?"
			onchange={(e) => onfield(node.id, 'label', e.currentTarget.value.trim() || null)}
			onkeydown={keys}
		></textarea>
	</label>

	<label class="row">
		<span>補足</span>
		<textarea
			class="field"
			rows="2"
			value={node.description ?? ''}
			placeholder="質問の下に出る説明(任意)"
			onchange={(e) => onfield(node.id, 'description', e.currentTarget.value.trim() || null)}
			onkeydown={keys}
		></textarea>
	</label>

	<label class="row">
		<span>ヘルプ</span>
		<textarea
			class="field"
			rows="2"
			value={node.help ?? ''}
			placeholder="質問文の横の「?」にマウスを乗せると出る解説(任意)"
			onchange={(e) => onfield(node.id, 'help', e.currentTarget.value.trim() || null)}
			onkeydown={keys}
		></textarea>
	</label>

	<div class="row">
		<span>回答の種類</span>
		<div class="types" role="group" aria-label="回答の種類">
			{#each Object.entries(ANSWER_LABEL) as [type, label] (type)}
				{@const k = nodeKind({ ...node, answer: type as AnswerType })}
				<button aria-pressed={answer === type} onclick={() => setAnswer(type as AnswerType)}>
					<k.icon size={13} />{label}
				</button>
			{/each}
		</div>
	</div>

	{#if hasOptions(answer)}
		<div class="row">
			<span>選択肢</span>
			<ul class="options">
				<li class="options-head"><span>値(条件で使う)</span><span>表示名</span></li>
				{#each options as o, i (`${i}:${o.value}`)}
					<li>
						<input
							class="field mono"
							value={String(o.value)}
							onchange={(e) => {
								const v = parseValue(o, e.currentTarget.value);
								if (v === null) e.currentTarget.value = String(o.value);
								else editOption(i, { value: v });
							}}
							onkeydown={keys}
						/>
						<input
							class="field"
							value={o.label}
							onchange={(e) => editOption(i, { label: e.currentTarget.value.trim() || String(o.value) })}
							onkeydown={keys}
						/>
						<span class="ops">
							<button class="btn icon ghost" disabled={i === 0} onclick={() => move(i, -1)} aria-label="上へ">
								<ArrowUp size={13} />
							</button>
							<button
								class="btn icon ghost"
								disabled={i === options.length - 1}
								onclick={() => move(i, 1)}
								aria-label="下へ"
							>
								<ArrowDown size={13} />
							</button>
							<button
								class="btn icon ghost danger"
								disabled={options.length <= 1}
								onclick={() => writeOptions(options.filter((_, j) => j !== i))}
								aria-label="削除"
							>
								<Trash2 size={13} />
							</button>
						</span>
					</li>
				{/each}
			</ul>
			<button class="btn soft add" onclick={addOption}><Plus size={14} />選択肢を追加</button>
		</div>
	{/if}

	<label class="switch-row">
		<span>回答を必須にする</span>
		<input
			type="checkbox"
			class="switch"
			checked={node.required}
			onchange={(e) => onfield(node.id, 'required', e.currentTarget.checked)}
		/>
	</label>

	<label class="row">
		<span>uid</span>
		<input
			class="field mono"
			class:invalid={idError}
			value={idDraft ?? node.id}
			oninput={(e) => (idDraft = e.currentTarget.value.trim())}
			onblur={commitId}
			onkeydown={keys}
		/>
	</label>
	{#if idError}
		<p class="err">{idError}</p>
	{:else}
		<p class="hint uid-hint">
			回答YAMLのキーになり、条件式からこの名前で参照します。{usedBy
				? `変えると、使っている ${usedBy} か所の条件も書き換わります。`
				: ''}
		</p>
	{/if}
	{/if}
</div>

<style>
	.inspector {
		padding: 14px;
	}
	.head {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		margin-bottom: 6px;
	}
	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 7px;
		background: var(--accent);
		color: #fff;
	}
	h3 {
		margin: 0;
		font-size: 13px;
	}
	.hint {
		margin: 1px 0 0;
	}
	.head > div {
		flex: 1;
		min-width: 0;
	}
	.fold :global(svg) {
		transform: rotate(-90deg);
		transition: transform 0.15s;
	}
	.fold.open :global(svg) {
		transform: none;
	}
	.row {
		display: flex;
		flex-direction: column;
		gap: 5px;
		margin-top: 12px;
		color: var(--text-2);
		font-size: 12px;
	}
	textarea.field {
		height: auto;
		padding: 7px 10px;
		line-height: 1.5;
		resize: vertical;
	}
	.types {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 4px;
	}
	.types button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		height: 30px;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text-2);
		font-size: 12px;
		cursor: pointer;
	}
	.types button:hover {
		border-color: var(--line-strong);
	}
	.types button[aria-pressed='true'] {
		border-color: var(--accent);
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: 600;
	}
	.options {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.options li {
		display: grid;
		grid-template-columns: 1fr 1.3fr auto;
		align-items: center;
		gap: 4px;
	}
	.options .field {
		height: 30px;
		font-size: 12px;
	}
	.options-head span {
		color: var(--muted);
		font-size: 10.5px;
	}
	.ops {
		display: flex;
	}
	.ops .btn {
		width: 24px;
		height: 24px;
	}
	.add {
		align-self: flex-start;
		height: 28px;
		margin-top: 2px;
		font-size: 12px;
	}
	.switch-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 14px;
		color: var(--text-2);
		font-size: 12px;
		cursor: pointer;
	}
	.mono {
		font-family: var(--mono);
	}
	.invalid {
		border-color: var(--danger);
	}
	.err {
		margin: 4px 0 0;
		color: var(--danger);
		font-size: 11.5px;
	}
	.uid-hint {
		margin-top: 4px;
		line-height: 1.6;
	}
</style>
