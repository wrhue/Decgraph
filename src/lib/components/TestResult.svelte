<!-- テストモードの右ペーン。選んだテストの結果(確かめた項目ごとの期待と実際、通った設問) -->
<script lang="ts">
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
	import Info from '@lucide/svelte/icons/info';
	import PanelRightClose from '@lucide/svelte/icons/panel-right-close';
	import { breakdown, outcomeText } from '#lib/core/play.ts';
	import { roundTo } from '#lib/core/expr.ts';
	import type { TestCase, TestRun } from '#lib/core/testcase.ts';
	import type { Scalar, Schema, Value } from '#lib/core/types.ts';

	let {
		schema,
		test,
		run,
		stale,
		oncollapse
	}: {
		schema: Schema | null;
		test: TestCase | null;
		run: TestRun | null;
		stale: boolean;
		oncollapse?: () => void;
	} = $props();

	const byId = $derived(new Map(schema?.nodes.map((n) => [n.id, n])));
	/** 回答を画面用の日本語にする(回答ペーンと同じ見せ方) */
	function show(id: string, v: Value): string {
		if (v === null || v === undefined) return '(未回答)';
		if (v === true) return 'はい';
		if (v === false) return 'いいえ';
		const options = byId.get(id)?.options ?? [];
		const label = (x: Scalar) => options.find((o) => o.value === x)?.label ?? String(x);
		return Array.isArray(v) ? v.map(label).join('、') : label(v);
	}
	const details = $derived(schema && run ? breakdown(schema, run.walk) : []);
	const num = (v: number, sign = false) => (sign && roundTo(v) > 0 ? '+' : '') + roundTo(v).toLocaleString('ja-JP');
</script>

<div class="pane">
	<div class="panel-head">
		<ClipboardCheck size={15} strokeWidth={2} />
		<h2 class="panel-title">テスト結果</h2>
		{#if oncollapse}
			<button class="btn ghost icon collapse" onclick={oncollapse} title="テスト結果を畳む" aria-label="テスト結果を畳む">
				<PanelRightClose size={15} />
			</button>
		{/if}
	</div>

	<div class="scroll">
		<div class="content">
			{#if !test}
				<p class="hint">左の一覧からテストを選ぶと、ここに結果が出ます。</p>
			{:else}
				<h3 class="title">{test.name}</h3>
				{#if !run}
					<p class="hint">まだ実行していません。左の「すべて実行」を押してください。</p>
				{:else}
					<p class="verdict" class:ok={run.ok}>
						{#if run.ok}<CircleCheck size={16} />成功{:else}<CircleX size={16} />失敗{/if}
						{#if stale}<span class="stale">(実行した後に変更あり)</span>{/if}
					</p>

					{#if run.checks.length}
						<table class="checks">
							<thead><tr><th>確かめた項目</th><th>期待</th><th>実際</th></tr></thead>
							<tbody>
								{#each run.checks as c, i (i)}
									<tr class:bad={!c.ok}>
										<th>
											<span class="mark">{#if c.ok}<CircleCheck size={13} />{:else}<CircleX size={13} />{/if}</span>{c.label}
										</th>
										<td>{c.expected}</td>
										<td>{c.actual}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					{/if}
					{#each run.notes as n, i (i)}
						<p class="note"><Info size={13} />{n}</p>
					{/each}

					{#if run.walk.outcome && schema}
						<section class="outcome">
							<h4>判定</h4>
							<p class="outcome-label">{outcomeText(schema, run.params, run.walk, run.walk.outcome.label)}</p>
							{#if run.walk.outcome.description}
								<p class="outcome-desc">{outcomeText(schema, run.params, run.walk, run.walk.outcome.description)}</p>
							{/if}
						</section>
					{/if}

					{#each details as d (d.var)}
						<table class="breakdown">
							<caption>{d.label}の内訳</caption>
							<tbody>
								{#each d.rows as r, i (i)}
									<tr><th>{r.label}</th><td>{num(r.delta, r.node !== '')}</td></tr>
								{/each}
							</tbody>
							<tfoot><tr><th>合計</th><td>{num(d.total)}</td></tr></tfoot>
						</table>
					{/each}

					<section>
						<h4>聞かれた設問({run.walk.answered.length} 問)</h4>
						<ol class="answers">
							{#each run.walk.answered as id (id)}
								<li>
									<span class="q">{byId.get(id)?.label ?? id}</span>
									<span class="a">{show(id, run.walk.values[id])}</span>
								</li>
							{/each}
						</ol>
					</section>
				{/if}
			{/if}
		</div>
	</div>
</div>

<style>
	.pane {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.collapse {
		margin-left: auto;
		width: 28px;
		height: 28px;
	}
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.content {
		padding: 18px 18px 32px;
	}
	.title {
		font-size: 16px;
		line-height: 1.45;
	}
	.verdict {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 8px 0 14px;
		color: var(--danger);
		font-weight: 700;
	}
	.verdict.ok {
		color: var(--ok);
	}
	.stale {
		color: var(--warn);
		font-size: 12px;
		font-weight: 400;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 12.5px;
	}
	.checks th,
	.checks td {
		padding: 6px 8px;
		border: 1px solid var(--line);
		text-align: left;
		vertical-align: top;
		overflow-wrap: anywhere;
	}
	.checks thead th {
		background: var(--surface-2, var(--tint));
		color: var(--muted);
		font-size: 11.5px;
		font-weight: 600;
	}
	.checks tbody th {
		font-weight: 500;
		white-space: nowrap;
	}
	.checks .mark {
		display: inline-flex;
		margin-right: 5px;
		vertical-align: -2px;
		color: var(--ok);
	}
	.checks tr.bad td,
	.checks tr.bad th {
		background: var(--danger-soft);
	}
	.checks tr.bad .mark {
		color: var(--danger);
	}
	.note {
		display: flex;
		gap: 6px;
		margin: 10px 0 0;
		color: var(--muted);
		font-size: 12px;
		line-height: 1.55;
	}
	.note :global(svg) {
		flex: none;
		margin-top: 2px;
	}
	section {
		margin-top: 18px;
	}
	h4 {
		margin-bottom: 6px;
		color: var(--muted);
		font-size: 11.5px;
		font-weight: 600;
	}
	.outcome {
		padding: 12px 14px;
		border: 1px solid var(--ok-line);
		border-radius: 10px;
		background: var(--ok-softer);
	}
	.outcome-label {
		margin: 0;
		font-size: 15px;
		font-weight: 700;
	}
	.outcome-desc {
		margin: 6px 0 0;
		color: var(--text-2);
		font-size: 12.5px;
		line-height: 1.65;
		white-space: pre-line;
	}
	.breakdown {
		margin-top: 14px;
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
		font-weight: 400;
		text-align: left;
	}
	.breakdown td {
		padding-left: 12px;
		font-variant-numeric: tabular-nums;
		text-align: right;
		white-space: nowrap;
	}
	.breakdown tfoot th,
	.breakdown tfoot td {
		border-bottom: none;
		font-weight: 700;
	}
	.answers {
		margin: 0;
		padding-left: 22px;
		font-size: 12.5px;
	}
	.answers li {
		padding: 4px 0;
		border-bottom: 1px solid var(--line);
	}
	.answers .q {
		display: block;
		color: var(--text-2);
	}
	.answers .a {
		font-weight: 600;
	}
</style>
