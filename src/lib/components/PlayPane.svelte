<script lang="ts">
	import { buildAnswerYaml, initialParams, type WalkResult } from '#lib/core/play.ts';
	import type { Problem, Schema, Value } from '#lib/core/types.ts';
	import QuestionForm from './QuestionForm.svelte';

	let {
		schema,
		problems,
		params,
		answers,
		result,
		onstart,
		onanswer,
		onjump,
		onrestart,
		onsave,
		oncopy
	}: {
		schema: Schema | null;
		problems: Problem[];
		/** 再生中のパラメーター値 */
		params: Record<string, Value>;
		/** これまでに入力された回答(経路外のものも含む) */
		answers: Record<string, Value>;
		/** 再生中の経路。開始前は null */
		result: WalkResult | null;
		onstart: (params: Record<string, Value>) => void;
		onanswer: (id: string, value: Value) => void;
		/** n 問目(0始まり)へ戻る */
		onjump: (step: number) => void;
		onrestart: () => void;
		onsave: (yaml: string) => void;
		oncopy: (yaml: string) => void;
	} = $props();

	const errors = $derived(problems.filter((p) => p.level === 'error'));

	// 開始フォーム: デフォルト値 → URLクエリ → 手入力 の順に上書きされる
	const defaults = $derived(
		schema ? initialParams(schema, new URLSearchParams(location.search)) : {}
	);
	let overrides = $state<Record<string, Value>>({});
	const paramValue = (name: string) => (name in overrides ? overrides[name] : defaults[name]);
	const start = (e: SubmitEvent) => {
		e.preventDefault();
		onstart(Object.fromEntries((schema?.params ?? []).map((p) => [p.name, paramValue(p.name)])));
	};

	const byId = $derived(new Map(schema?.nodes.map((n) => [n.id, n])));
	const answerYaml = $derived(
		schema && result && !result.current ? buildAnswerYaml(schema, params, result, new Date()) : ''
	);
	const show = (v: Value) => (v === null ? '(未回答)' : Array.isArray(v) ? v.join(', ') : String(v));
</script>

<div class="play">
	{#if !schema || errors.length}
		<h2>再生できません</h2>
		<p class="muted">スキーマのエラーを直すと再生できます。</p>
		<ul class="errors">
			{#each errors as p, i (i)}
				<li>{p.message}</li>
			{/each}
		</ul>
	{:else if !result}
		<h2>{schema.title ?? schema.id}</h2>
		<p class="muted"><code>{schema.id}</code> / version <code>{schema.version}</code></p>
		<form onsubmit={start}>
			{#each schema.params as p (p.name)}
				<label class="param">
					<span>{p.label ?? p.name} <code>::{p.name}</code></span>
					{#if p.type === 'boolean'}
						<input
							type="checkbox"
							checked={paramValue(p.name) === true}
							onchange={(e) => (overrides[p.name] = e.currentTarget.checked)}
						/>
					{:else}
						<input
							type={p.type === 'number' ? 'number' : 'text'}
							step="any"
							value={paramValue(p.name) ?? ''}
							oninput={(e) => {
								const s = e.currentTarget.value;
								overrides[p.name] = s === '' ? null : p.type === 'number' ? Number(s) : s;
							}}
						/>
					{/if}
				</label>
			{/each}
			<button type="submit" class="primary start">開始</button>
		</form>
	{:else}
		{#if result.current}
			<p class="progress">{result.answered.length + 1} 問目</p>
			{#key result.current.id}
				<QuestionForm
					node={result.current}
					initial={answers[result.current.id] ?? null}
					canBack={result.answered.length > 0}
					onnext={(v) => onanswer(result.current!.id, v)}
					onback={() => onjump(result.answered.length - 1)}
				/>
			{/key}
		{:else}
			<h2>回答が完了しました</h2>
			<pre class="yaml">{answerYaml}</pre>
			<div class="actions">
				<button class="primary" onclick={() => onsave(answerYaml)}>回答YAMLを保存</button>
				<button onclick={() => oncopy(answerYaml)}>コピー</button>
			</div>
		{/if}

		{#if result.answered.length}
			<h3>これまでの回答</h3>
			<ol class="history">
				{#each result.answered as id, i (id)}
					<li>
						<button class="link" onclick={() => onjump(i)} title="この設問に戻る">
							<span class="q">{byId.get(id)?.label ?? id}</span>
							<span class="a"><code>{id}</code>: {show(result.values[id])}</span>
						</button>
					</li>
				{/each}
			</ol>
		{/if}
		<button class="restart" onclick={onrestart}>最初からやり直す</button>
	{/if}
</div>

<style>
	.play {
		max-width: 520px;
		margin: 0 auto;
		padding: 28px 24px;
	}
	h2 {
		margin: 0;
		font-size: 20px;
	}
	h3 {
		margin: 32px 0 8px;
		font-size: 12px;
		font-weight: 600;
		color: var(--muted);
	}
	.muted {
		margin: 4px 0 0;
		color: var(--muted);
		font-size: 13px;
	}
	.errors {
		margin: 16px 0 0;
		padding-left: 18px;
		color: var(--danger);
		font-size: 13px;
	}
	.param {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		margin-top: 16px;
		font-size: 13px;
	}
	.param input:not([type='checkbox']) {
		width: 100%;
		padding: 8px 10px;
	}
	.start {
		margin-top: 20px;
	}
	.progress {
		margin: 0 0 8px;
		font-size: 12px;
		color: var(--muted);
	}
	.yaml {
		margin: 16px 0;
		padding: 12px;
		overflow: auto;
		background: var(--surface-2);
		border: 1px solid var(--line);
		border-radius: 6px;
		font-size: 12px;
	}
	.actions {
		display: flex;
		gap: 8px;
	}
	.history {
		margin: 0;
		padding: 0;
		list-style: none;
		border-top: 1px solid var(--line);
	}
	.link {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		width: 100%;
		padding: 8px 4px;
		border: none;
		border-bottom: 1px solid var(--line);
		border-radius: 0;
		background: none;
		text-align: left;
	}
	.link:hover {
		background: var(--surface-2);
	}
	.q {
		font-size: 12px;
		color: var(--muted);
	}
	.a {
		font-size: 13px;
	}
	.restart {
		margin-top: 24px;
	}
</style>
