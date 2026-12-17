<!-- テストモードの左ペーン。テストケースYAMLに書いたテストの一覧と、まとめて実行するボタン -->
<script lang="ts">
	import Circle from '@lucide/svelte/icons/circle';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import FlaskConical from '@lucide/svelte/icons/flask-conical';
	import PanelLeftClose from '@lucide/svelte/icons/panel-left-close';
	import Play from '@lucide/svelte/icons/play';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import type { TestCase, TestRun } from '#lib/core/testcase.ts';

	let {
		tests,
		runs,
		stale,
		blocked,
		selected,
		onrun,
		onselect,
		oncollapse
	}: {
		tests: TestCase[];
		/** 実行結果(tests と同じ順)。まだ実行していなければ null */
		runs: TestRun[] | null;
		/** 実行した後にスキーマかテストケースが変わった */
		stale: boolean;
		/** 実行できない理由。実行できるなら null */
		blocked: string | null;
		selected: number | null;
		onrun: () => void;
		onselect: (index: number) => void;
		oncollapse?: () => void;
	} = $props();

	const passed = $derived(runs?.filter((r) => r.ok).length ?? 0);
	const failed = $derived(runs ? runs.length - passed : 0);
</script>

<aside class="panel glass">
	<div class="panel-head">
		<FlaskConical size={15} strokeWidth={2} />
		<h2 class="panel-title">テスト</h2>
		<span class="count">{tests.length} 件</span>
		{#if oncollapse}
			<button class="btn ghost icon collapse" onclick={oncollapse} title="テスト一覧を畳む" aria-label="テスト一覧を畳む">
				<PanelLeftClose size={15} />
			</button>
		{/if}
	</div>

	<div class="run-bar">
		<button class="btn primary run" onclick={onrun} disabled={!!blocked || tests.length === 0}>
			<Play size={14} />すべて実行
		</button>
		{#if blocked}
			<p class="status warn"><TriangleAlert size={13} />{blocked}</p>
		{:else if runs}
			<p class="status" class:bad={failed > 0} class:ok={failed === 0}>
				{#if failed}<CircleX size={14} />{runs.length} 件中 {failed} 件失敗{:else}<CircleCheck size={14} />{runs.length} 件すべて成功{/if}
			</p>
			{#if stale}<p class="status stale">実行した後に変更があります。もう一度実行してください。</p>{/if}
		{:else}
			<p class="status hint">「すべて実行」を押すと、結果がここと右のペーンに出ます。</p>
		{/if}
	</div>

	<div class="scroll">
		{#if tests.length === 0}
			<p class="empty hint">
				テストケースがありません。下の「テストケース(YAML)」に書くか、編集モードで最後まで回答して「テストケースに追加」を押してください。
			</p>
		{:else}
			<ul class="list">
				{#each tests as t, i (i)}
					{@const run = runs?.[i]}
					<li>
						<button class="item" class:active={selected === i} onclick={() => onselect(i)} aria-current={selected === i}>
							<span class="mark" class:ok={run?.ok} class:bad={run && !run.ok} class:stale>
								{#if !run}<Circle size={14} />{:else if run.ok}<CircleCheck size={14} />{:else}<CircleX size={14} />{/if}
							</span>
							<span class="name">{t.name}</span>
							{#if run}
								<span class="outcome">{run.walk.outcome?.id ?? '判定なし'}</span>
							{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</aside>

<style>
	.panel {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		border-right: 1px solid var(--glass-line);
	}
	.count {
		color: var(--muted);
		font-size: 12px;
	}
	.collapse {
		margin-left: auto;
		width: 28px;
		height: 28px;
	}
	.run-bar {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px 14px;
		border-bottom: 1px solid var(--line);
	}
	.run {
		justify-content: center;
		height: 34px;
	}
	.status {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0;
		font-size: 12.5px;
		line-height: 1.5;
	}
	.status.ok {
		color: var(--ok);
		font-weight: 600;
	}
	.status.bad {
		color: var(--danger);
		font-weight: 600;
	}
	.status.warn,
	.status.stale {
		color: var(--warn);
	}
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.empty {
		margin: 0;
		padding: 14px;
		line-height: 1.6;
	}
	.list {
		margin: 0;
		padding: 6px;
		list-style: none;
	}
	.item {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		width: 100%;
		padding: 7px 8px;
		border: none;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--text);
		font-size: 12.5px;
		line-height: 1.45;
		text-align: left;
		cursor: pointer;
	}
	.item:hover {
		background: var(--tint);
	}
	.item.active {
		background: var(--accent-soft);
		box-shadow: inset 0 0 0 1px var(--accent-line);
	}
	.mark {
		display: flex;
		flex: none;
		margin-top: 2px;
		color: var(--muted);
	}
	.mark.ok {
		color: var(--ok);
	}
	.mark.bad {
		color: var(--danger);
	}
	.mark.stale {
		opacity: 0.45;
	}
	.name {
		flex: 1;
		min-width: 0;
	}
	.outcome {
		flex: none;
		max-width: 40%;
		overflow: hidden;
		color: var(--muted);
		font-family: var(--mono, monospace);
		font-size: 11px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
