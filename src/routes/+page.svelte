<script lang="ts">
	import aiPrompt from '#lib/ai-prompt.md?raw';
	import Graph from '#lib/components/Graph.svelte';
	import PlayPane from '#lib/components/PlayPane.svelte';
	import { walk } from '#lib/core/play.ts';
	import { hasErrors, parseSchema } from '#lib/core/schema.ts';
	import type { Value } from '#lib/core/types.ts';
	import { setEdgeWhen, setNodePos } from '#lib/core/yaml-edit.ts';
	import { openYaml, saveYamlAs, writeYaml } from '#lib/file.ts';
	import sample from '#lib/sample.yaml?raw';

	// --- スキーマ(YAMLテキストが唯一の正)
	let yamlText = $state(sample);
	let savedText = $state(sample);
	let file = $state.raw<{ name: string; handle: FileSystemFileHandle | null } | null>(null);
	const dirty = $derived(yamlText !== savedText);

	const parsed = $derived(parseSchema(yamlText));
	const schema = $derived(parsed.schema);
	const problems = $derived(parsed.problems);
	const errorCount = $derived(problems.filter((p) => p.level === 'error').length);
	let showYaml = $state(true);

	// --- 再生
	let started = $state(false);
	let params = $state.raw<Record<string, Value>>({});
	let answers = $state<Record<string, Value>>({});
	let step = $state(0);
	const result = $derived(
		schema && started && !hasErrors(problems) ? walk(schema, params, answers, step) : null
	);

	function restart() {
		started = false;
		answers = {};
		step = 0;
	}

	// --- 通知
	let notice = $state('');
	let noticeTimer: ReturnType<typeof setTimeout>;
	function flash(message: string) {
		notice = message;
		clearTimeout(noticeTimer);
		noticeTimer = setTimeout(() => (notice = ''), 2500);
	}
	async function guard(action: () => Promise<void>) {
		try {
			await action();
		} catch (e) {
			flash(`失敗しました: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	// --- ファイル
	const open = () =>
		guard(async () => {
			if (dirty && !confirm('保存していない変更があります。破棄して別のファイルを開きますか?')) return;
			const opened = await openYaml();
			if (!opened) return;
			yamlText = savedText = opened.text;
			file = { name: opened.name, handle: opened.handle };
			restart();
		});

	const saveAs = () =>
		guard(async () => {
			const saved = await saveYamlAs(yamlText, file?.name ?? `${schema?.id || 'schema'}.yaml`);
			if (!saved) return;
			file = saved;
			savedText = yamlText;
			flash(`${saved.name} を保存しました`);
		});

	const save = () => {
		const handle = file?.handle;
		if (!handle) return saveAs();
		return guard(async () => {
			await writeYaml(handle, yamlText);
			savedText = yamlText;
			flash(`${file?.name} を上書き保存しました`);
		});
	};

	const copy = (text: string, what: string) =>
		guard(async () => {
			await navigator.clipboard.writeText(text);
			flash(`${what}をコピーしました`);
		});

	const saveAnswers = (yaml: string) =>
		guard(async () => {
			const saved = await saveYamlAs(yaml, `${schema?.id || 'answers'}-answers.yaml`);
			if (saved) flash(`${saved.name} を保存しました`);
		});
</script>

<svelte:window
	onkeydown={(e) => {
		if ((e.ctrlKey || e.metaKey) && e.key === 's') {
			e.preventDefault();
			save();
		}
	}}
	onbeforeunload={(e) => {
		if (dirty) e.preventDefault();
	}}
/>

<div class="app">
	<header>
		<h1>Decgraph</h1>
		<span class="file">
			{file?.name ?? 'サンプル(未保存)'}{#if dirty}<span class="dirty" title="未保存の変更があります"> ●</span>{/if}
		</span>
		<button onclick={open}>開く</button>
		<button onclick={save} disabled={!dirty && !!file}>保存</button>
		<button onclick={saveAs}>別名で保存</button>
		<span class="notice" role="status">{notice}</span>
		<button onclick={() => copy(aiPrompt, 'AI用プロンプト')} title="ChatGPTなどに渡すスキーマ仕様のプロンプト">
			AI用プロンプトをコピー
		</button>
	</header>

	<main>
		<section class="editor">
			<div class="graph">
				{#if schema}
					<Graph
						{schema}
						{problems}
						{result}
						onmove={(moved) => {
							yamlText = moved.reduce((text, m) => setNodePos(text, m.id, m.pos), yamlText);
						}}
						onwhen={(index, when) => (yamlText = setEdgeWhen(yamlText, index, when))}
					/>
				{:else}
					<p class="empty">YAMLを読み込めないため、グラフを表示できません。</p>
				{/if}
			</div>

			<div class="source" class:open={showYaml}>
				<div class="bar">
					<button class="toggle" aria-expanded={showYaml} onclick={() => (showYaml = !showYaml)}>
						{showYaml ? '▾' : '▸'} スキーマYAML
					</button>
					<span class="count" class:bad={errorCount > 0}>
						{#if problems.length === 0}
							問題なし
						{:else}
							エラー {errorCount} / 警告 {problems.length - errorCount}
						{/if}
					</span>
				</div>
				{#if problems.length}
					<ul class="problems">
						{#each problems as p, i (i)}
							<li class={p.level}>{p.level === 'error' ? 'エラー' : '警告'}: {p.message}</li>
						{/each}
					</ul>
				{/if}
				{#if showYaml}
					<textarea aria-label="スキーマYAML" spellcheck="false" bind:value={yamlText}></textarea>
				{/if}
			</div>
		</section>

		<section class="player">
			<PlayPane
				{schema}
				{problems}
				{params}
				{answers}
				{result}
				onstart={(p) => {
					params = p;
					answers = {};
					step = 0;
					started = true;
				}}
				onanswer={(id, value) => {
					answers[id] = value;
					step = (result?.answered.length ?? 0) + 1;
				}}
				onjump={(n) => (step = n)}
				onrestart={restart}
				onsave={saveAnswers}
				oncopy={(yaml) => copy(yaml, '回答YAML')}
			/>
		</section>
	</main>
</div>

<style>
	.app {
		display: grid;
		grid-template-rows: auto 1fr;
		height: 100vh;
	}
	header {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
		background: var(--surface);
	}
	h1 {
		margin: 0 4px 0 0;
		font-size: 15px;
	}
	.file {
		margin-right: 8px;
		font-family: var(--mono);
		font-size: 12px;
		color: var(--muted);
	}
	.dirty {
		color: var(--warn);
	}
	.notice {
		flex: 1;
		text-align: right;
		font-size: 12px;
		color: var(--muted);
	}
	main {
		display: grid;
		grid-template-columns: minmax(0, 3fr) minmax(320px, 2fr);
		min-height: 0;
	}
	.editor {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		min-height: 0;
		border-right: 1px solid var(--line);
	}
	.graph {
		min-height: 0;
	}
	.empty {
		margin: 0;
		padding: 24px;
		color: var(--muted);
	}
	.source {
		display: flex;
		flex-direction: column;
		min-height: 0;
		max-height: 45vh;
		border-top: 1px solid var(--line);
	}
	.source.open {
		height: 36vh;
	}
	.toggle {
		padding: 0;
		border: none;
		background: none;
		color: inherit;
	}
	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 6px 12px;
		font-size: 12px;
		color: var(--muted);
		background: var(--surface);
		border-bottom: 1px solid var(--line);
	}
	.count.bad {
		color: var(--danger);
		font-weight: 600;
	}
	.problems {
		flex: none;
		max-height: 9em;
		margin: 0;
		padding: 6px 12px;
		overflow: auto;
		list-style: none;
		font-size: 12px;
		line-height: 1.6;
		border-bottom: 1px solid var(--line);
	}
	.problems .error {
		color: var(--danger);
	}
	.problems .warning {
		color: var(--warn);
	}
	textarea {
		flex: 1;
		min-height: 0;
		padding: 10px 12px;
		border: none;
		resize: none;
		background: var(--bg);
		font-family: var(--mono);
		font-size: 12px;
		line-height: 1.5;
		tab-size: 2;
	}
	textarea:focus-visible {
		outline: none;
		background: var(--surface);
	}
	.player {
		min-height: 0;
		overflow: auto;
		background: var(--surface);
	}
</style>
