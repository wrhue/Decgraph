<script lang="ts">
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Copy from '@lucide/svelte/icons/copy';
	import Download from '@lucide/svelte/icons/download';
	import MessageCircleQuestion from '@lucide/svelte/icons/message-circle-question-mark';
	import PanelRightClose from '@lucide/svelte/icons/panel-right-close';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Play from '@lucide/svelte/icons/play';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { breakdown, buildAnswerYaml, initialParams, outcomeText, type WalkResult } from '#lib/core/play.ts';
	import type { Problem, Scalar, Schema, Value } from '#lib/core/types.ts';
	import FileCode from '@lucide/svelte/icons/file-code';
	import ListPlus from '@lucide/svelte/icons/list-plus';
	import Zap from '@lucide/svelte/icons/zap';
	import AnswerYaml from './AnswerYaml.svelte';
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
		oncopy,
		oncollapse,
		onaddtest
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
		/** 回答ペーンを畳む。渡されたときだけボタンを出す */
		oncollapse?: () => void;
		/** 回答し終えた結果を、テストケースYAMLに足す */
		onaddtest?: () => void;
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
	/** 回答が進むたびに育っていく回答YAML(下に常時表示) */
	const answerYaml = $derived(
		schema && result ? buildAnswerYaml(schema, params, result, new Date()) : ''
	);
	const finished = $derived(!!result && !result.current);
	const details = $derived(schema && result?.outcome ? breakdown(schema, result) : []);
	/** 内訳の数値。小数は四捨五入し、増減には符号を付ける */
	const num = (v: number, sign = false) =>
		(sign && Math.round(v) > 0 ? '+' : '') + Math.round(v).toLocaleString('ja-JP');
	/** 回答を画面用の日本語にする。選択肢は value ではなく label を出す */
	function show(id: string, v: Value): string {
		if (v === null) return '(未回答)';
		if (v === true) return 'はい';
		if (v === false) return 'いいえ';
		const options = byId.get(id)?.options ?? [];
		const label = (x: Scalar) => options.find((o) => o.value === x)?.label ?? String(x);
		return Array.isArray(v) ? v.map(label).join('、') : label(v);
	}
</script>

<div class="pane">
	<div class="panel-head">
		<MessageCircleQuestion size={15} strokeWidth={2} />
		<h2 class="panel-title">回答</h2>
		{#if result}
			<button class="btn ghost restart" onclick={onrestart}><RotateCcw size={14} />最初から</button>
		{/if}
		{#if oncollapse}
			<button class="btn ghost icon collapse" onclick={oncollapse} title="回答ペーンを畳む" aria-label="回答ペーンを畳む">
				<PanelRightClose size={15} />
			</button>
		{/if}
	</div>

	<div class="scroll">
		<div class="content">
			{#if !schema || errors.length}
				<div class="notice">
					<span class="badge warn"><TriangleAlert size={20} /></span>
					<h3>スキーマに直すところがあります</h3>
					<p class="hint">左下のスキーマを直すと、ここで回答を試せます。</p>
					<ul class="errors">
						{#each errors as p, i (i)}
							<li>{p.message}</li>
						{/each}
					</ul>
				</div>
			{:else if !result}
				<div class="welcome">
					<span class="badge"><MessageCircleQuestion size={22} /></span>
					<h3>{schema.title ?? schema.id}</h3>
					<p class="hint"><code>{schema.id}</code> ・ バージョン <code>{schema.version}</code></p>
				</div>
				<form class="card" onsubmit={start}>
					{#if schema.params.length}
						<h4 class="section-title">回答の前に</h4>
						{#each schema.params as p (p.name)}
							<label class="param">
								<span class="param-label">{p.label ?? p.name}</span>
								{#if p.type === 'boolean'}
									<input
										type="checkbox"
										class="switch"
										checked={paramValue(p.name) === true}
										onchange={(e) => (overrides[p.name] = e.currentTarget.checked)}
									/>
								{:else}
									<input
										class="field"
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
					{:else}
						<p class="hint ready">準備ができたら始めましょう。</p>
					{/if}
					<button type="submit" class="btn primary large start"><Play size={16} />回答をはじめる</button>
				</form>
			{:else}
				{#if result.current}
					<div class="card question">
						<span class="step">質問 {result.answered.length + 1}</span>
						{#key result.current.id}
							<QuestionForm
								node={result.current}
								initial={answers[result.current.id] ?? null}
								canBack={result.answered.length > 0}
								onnext={(v) => onanswer(result.current!.id, v)}
								onback={() => onjump(result.answered.length - 1)}
							/>
						{/key}
					</div>
				{:else}
					{#if result.outcome}
						<div class="outcome">
							<span class="eyebrow"><BadgeCheck size={15} />判定結果</span>
							<h3>{outcomeText(schema, params, result, result.outcome.label)}</h3>
							{#if result.interruptedBy}
								<p class="interrupted">
									<Zap size={13} />割り込み「{byId.get(result.interruptedBy)?.label ?? result.interruptedBy}」により、残りの質問を省いて判定しました
								</p>
							{/if}
							{#if result.outcome.description}
								<p class="outcome-desc">{outcomeText(schema, params, result, result.outcome.description)}</p>
							{/if}
							{#each details as d (d.var)}
								<table class="breakdown">
									<caption>{d.label}の内訳</caption>
									<tbody>
										{#each d.rows as r, i (i)}
											<tr class:minus={r.delta < 0}><th>{r.label}</th><td>{num(r.delta, true)}</td></tr>
										{/each}
									</tbody>
									<tfoot>
										<tr><th>合計</th><td>{num(d.total)}</td></tr>
									</tfoot>
								</table>
							{/each}
							<code class="outcome-id">{result.outcome.id}</code>
						</div>
					{:else}
						<div class="done">
							<span class="badge ok"><CircleCheck size={24} /></span>
							<h3>おつかれさまでした</h3>
							<p class="hint">すべての質問に回答しました。回答はYAMLとして保存できます。</p>
						</div>
					{/if}
					{#if onaddtest}
						<button class="btn ghost add-test" onclick={onaddtest} title="この回答と結果を、テストケースYAMLの末尾に足します">
							<ListPlus size={15} />この回答をテストケースに追加
						</button>
					{/if}
				{/if}

				{#if result.answered.length}
					<h4 class="section-title history-title">これまでの回答</h4>
					<ol class="history">
						{#each result.answered as id, i (id)}
							<li>
								<button onclick={() => onjump(i)} title="この質問に戻って答え直す">
									<span class="dot"><CircleCheck size={15} /></span>
									<span class="qa">
										<span class="q">{byId.get(id)?.label ?? id}</span>
										<span class="a">{show(id, result.values[id])}</span>
									</span>
									<span class="edit"><Pencil size={13} /></span>
								</button>
							</li>
						{/each}
					</ol>
				{/if}
			{/if}
		</div>
	</div>

	<section class="dock">
		<div class="dock-head">
			<FileCode size={14} strokeWidth={2} />
			<h3 class="dock-title">回答YAML</h3>
			{#if result}
				<span class="chip">{result.answered.length} 件{finished ? '・完了' : ''}</span>
				<div class="dock-actions">
					<button class="btn ghost" onclick={() => oncopy(answerYaml)}><Copy size={13} />コピー</button>
					<button class="btn {finished ? 'primary' : 'ghost'}" onclick={() => onsave(answerYaml)}>
						<Download size={13} />保存
					</button>
				</div>
			{/if}
		</div>
		<div class="dock-body">
			{#if result}
				<AnswerYaml value={answerYaml} />
			{:else}
				<p class="hint dock-empty">回答をはじめると、ここに回答YAMLが1行ずつ育っていきます。</p>
			{/if}
		</div>
	</section>
</div>

<style>
	.pane {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.restart {
		margin-left: auto;
		height: 28px;
	}
	.collapse {
		width: 28px;
		height: 28px;
		color: var(--muted);
	}
	/* 「最初から」が無いときは、畳むボタンを右端に寄せる */
	.panel-title + .collapse {
		margin-left: auto;
	}
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.content {
		max-width: 520px;
		margin: 0 auto;
		padding: 22px 20px 32px;
	}
	.card {
		padding: 18px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--surface);
		box-shadow: var(--shadow-sm);
	}
	.badge {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		margin-bottom: 10px;
		border-radius: 12px;
		background: var(--accent-soft);
		color: var(--accent);
	}
	.badge.ok {
		background: var(--ok-soft);
		color: var(--ok);
	}
	.badge.warn {
		background: var(--warn-soft);
		color: var(--warn);
	}
	h3 {
		margin: 0;
		font-size: 18px;
		font-weight: 700;
	}
	.hint {
		margin: 4px 0 0;
	}
	.welcome,
	.done,
	.notice {
		margin-bottom: 16px;
	}
	.errors {
		margin: 12px 0 0;
		padding: 12px 12px 12px 28px;
		border-radius: var(--radius);
		background: var(--danger-soft);
		color: var(--danger);
		font-size: 12px;
		line-height: 1.7;
	}
	.param {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		margin-top: 12px;
	}
	.param .field {
		height: 36px;
	}
	.param-label {
		color: var(--text-2);
		font-size: 12.5px;
	}
	.ready {
		margin: 0;
	}
	.start {
		width: 100%;
		margin-top: 18px;
	}
	.question {
		padding: 20px;
	}
	.step {
		display: inline-block;
		margin-bottom: 10px;
		padding: 2px 10px;
		border-radius: 999px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 11.5px;
		font-weight: 600;
	}
	.outcome {
		margin-bottom: 18px;
		padding: 20px;
		border: 1px solid var(--ok-line);
		border-radius: 12px;
		background: linear-gradient(180deg, var(--ok-softer), var(--surface));
		box-shadow: var(--shadow-sm);
	}
	.eyebrow {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--ok);
		font-size: 12px;
		font-weight: 600;
	}
	.outcome h3 {
		margin-top: 6px;
		font-size: 21px;
	}
	.outcome p {
		margin: 8px 0 0;
		color: var(--text-2);
		line-height: 1.7;
	}
	/* 見積もりの内訳など、改行した説明はそのまま改行して見せる */
	.outcome .outcome-desc {
		white-space: pre-line;
	}
	.outcome .interrupted {
		display: flex;
		align-items: center;
		gap: 5px;
		padding: 6px 10px;
		border-radius: 8px;
		background: var(--rose-soft);
		color: var(--rose-text);
		font-size: 12px;
	}
	.breakdown {
		width: 100%;
		margin-top: 14px;
		border-collapse: collapse;
		font-size: 12.5px;
	}
	.breakdown caption {
		padding-bottom: 4px;
		color: var(--muted);
		font-size: 11.5px;
		font-weight: 600;
		text-align: left;
	}
	.breakdown th,
	.breakdown td {
		padding: 4px 0;
		border-bottom: 1px solid var(--line);
		vertical-align: top;
	}
	.breakdown th {
		color: var(--text-2);
		font-weight: 400;
		text-align: left;
	}
	.breakdown td {
		padding-left: 12px;
		font-variant-numeric: tabular-nums;
		text-align: right;
		white-space: nowrap;
	}
	.breakdown .minus td {
		color: var(--ok);
	}
	.breakdown tfoot th,
	.breakdown tfoot td {
		border-bottom: none;
		color: var(--text);
		font-weight: 700;
	}
	.add-test {
		width: 100%;
		justify-content: center;
		margin: -6px 0 18px;
	}
	.outcome-id {
		display: inline-block;
		margin-top: 10px;
		color: var(--muted);
		font-size: 11px;
	}
	/* 下に常時表示する回答YAML */
	.dock {
		display: flex;
		flex: 0 0 38%;
		flex-direction: column;
		min-height: 160px;
		border-top: 1px solid var(--glass-line);
	}
	.dock-head {
		display: flex;
		align-items: center;
		gap: 7px;
		height: 38px;
		padding: 0 10px 0 14px;
		border-bottom: 1px solid var(--line);
		color: var(--text-2);
	}
	.dock-title {
		margin: 0;
		font-size: 12.5px;
		font-weight: 600;
	}
	.dock-actions {
		display: flex;
		gap: 4px;
		margin-left: auto;
	}
	.dock-actions .btn {
		height: 26px;
		padding: 0 9px;
		font-size: 12px;
	}
	.dock-body {
		flex: 1;
		min-height: 0;
		background: var(--tint);
	}
	.dock-empty {
		margin: 0;
		padding: 14px;
	}
	.history-title {
		margin: 26px 0 8px;
	}
	.history {
		margin: 0;
		padding: 0;
		overflow: hidden;
		list-style: none;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--surface);
	}
	.history li + li {
		border-top: 1px solid var(--line);
	}
	.history button {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 10px 12px;
		border: none;
		background: none;
		text-align: left;
		cursor: pointer;
	}
	.history button:hover {
		background: var(--accent-softer);
	}
	.dot {
		display: flex;
		color: var(--ok);
	}
	.qa {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		line-height: 1.4;
	}
	.q {
		overflow: hidden;
		color: var(--muted);
		font-size: 11.5px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.a {
		font-size: 13px;
		font-weight: 500;
	}
	.edit {
		display: flex;
		color: var(--muted);
		opacity: 0;
		transition: opacity 0.12s;
	}
	.history button:hover .edit {
		opacity: 1;
	}
</style>
