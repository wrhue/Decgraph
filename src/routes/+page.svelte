<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import FileCode from '@lucide/svelte/icons/file-code';
	import LayoutTemplate from '@lucide/svelte/icons/layout-template';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import Save from '@lucide/svelte/icons/save';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Workflow from '@lucide/svelte/icons/workflow';
	import ParamPanel from '#lib/components/ParamPanel.svelte';
	import YamlEditor from '#lib/components/YamlEditor.svelte';
	import aiPrompt from '#lib/ai-prompt.md?raw';
	import Graph from '#lib/components/Graph.svelte';
	import PlayPane from '#lib/components/PlayPane.svelte';
	import { walk } from '#lib/core/play.ts';
	import { hasErrors, parseSchema, refUsers, type NamedRef } from '#lib/core/schema.ts';
	import type { Value } from '#lib/core/types.ts';
	import {
		addParam,
		removeParam,
		renameGraph,
		setEdgeWhen,
		setGraphField,
		locateNode,
		renameNode,
		setNodeField,
		setNodeOptions,
		setNodePos,
		updateParam
	} from '#lib/core/yaml-edit.ts';
	import { openYaml, saveYamlAs, writeYaml } from '#lib/file.ts';
	import { TEMPLATES, type Template } from '#lib/templates/index.ts';

	// --- スキーマ(YAMLテキストが唯一の正)
	let yamlText = $state(TEMPLATES[0].yaml);
	let savedText = $state(TEMPLATES[0].yaml);
	let file = $state.raw<{ name: string; handle: FileSystemFileHandle | null } | null>(null);
	let templateName = $state(TEMPLATES[0].name);
	let showTemplates = $state(false);
	const dirty = $derived(yamlText !== savedText);

	const parsed = $derived(parseSchema(yamlText));
	const schema = $derived(parsed.schema);
	const problems = $derived(parsed.problems);
	const errorCount = $derived(problems.filter((p) => p.level === 'error').length);
	const warnCount = $derived(problems.length - errorCount);
	let showYaml = $state(true);
	let showProblems = $state(false);

	// --- 図とYAMLの行き来
	let selectedNode = $state<string | null>(null);
	let reveal = $state.raw<{ from: number; to: number; seq: number } | null>(null);
	let focus = $state.raw<{ ids: string[]; seq: number } | null>(null);
	let seq = 0;
	/** ノードの書かれているYAMLの行へ飛ぶ(YAML欄が畳まれていたら開く) */
	function revealNode(id: string) {
		const at = locateNode(yamlText, id);
		if (!at) return;
		showYaml = true;
		reveal = { ...at, seq: ++seq };
	}
	/** 一覧から選んだノードを、図でも選んで画面に収め、YAMLでも表示する */
	function pickNode(id: string) {
		selectedNode = id;
		focus = { ids: [id], seq: ++seq };
		revealNode(id);
	}

	// --- 図の上に重なるペーンの大きさ(全体表示や浮きパネルをその内側に収める)
	const SIDE_W = 288;
	let headH = $state(0);
	let sourceH = $state(0);
	let playerW = $state(0);
	const insets = $derived({ top: headH, right: playerW, bottom: sourceH, left: SIDE_W });

	// --- 変数・パラメーターの注目(使っているノードを図で光らせる)
	let spotlight = $state.raw<NamedRef | null>(null);
	const spotUsers = $derived(schema && spotlight ? refUsers(schema, spotlight) : null);
	function spot(target: NamedRef) {
		if (spotlight?.kind === target.kind && spotlight.name === target.name) {
			spotlight = null;
			return;
		}
		spotlight = target;
		if (!schema) return;
		const u = refUsers(schema, target);
		focus = { ids: [...u.writes, ...u.reads], seq: ++seq };
	}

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

	function useTemplate(t: Template) {
		showTemplates = false;
		if (dirty && !confirm('保存していない変更があります。破棄してテンプレートを開きますか?')) return;
		yamlText = savedText = t.yaml;
		file = null;
		templateName = t.name;
		restart();
	}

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
		if (e.key === 'Escape' && spotlight) spotlight = null;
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
		<div class="brand">
			<span class="logo"><Workflow size={17} strokeWidth={2.2} /></span>
			<h1>Decgraph</h1>
		</div>
		<span class="divider"></span>
		<span class="file">{file?.name ?? `テンプレート: ${templateName}`}</span>
		<span class="state" class:dirty>
			<i></i>{dirty ? '未保存の変更があります' : file ? '保存済み' : '未保存'}
		</span>

		<span class="notice" role="status">{notice}</span>

		<div class="menu-wrap">
			<button
				class="btn ghost"
				aria-expanded={showTemplates}
				aria-haspopup="menu"
				onclick={() => (showTemplates = !showTemplates)}
			>
				<LayoutTemplate size={15} />テンプレート
			</button>
			{#if showTemplates}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="menu-backdrop" onclick={() => (showTemplates = false)}></div>
				<div class="menu" role="menu">
					{#each TEMPLATES as t (t.id)}
						<button role="menuitem" onclick={() => useTemplate(t)}>
							<strong>{t.name}</strong>
							<span>{t.description}</span>
						</button>
					{/each}
				</div>
			{/if}
		</div>
		<button class="btn ghost" onclick={open}><FolderOpen size={15} />開く</button>
		<button class="btn ghost" onclick={save} disabled={!dirty && !!file} title="Ctrl+S">
			<Save size={15} />保存
		</button>
		<button class="btn ghost" onclick={saveAs}>別名で保存</button>
		<button
			class="btn soft"
			onclick={() => copy(aiPrompt, 'AI用プロンプト')}
			title="ChatGPTなどに貼り付けると、スキーマYAMLを書いてもらえます"
		>
			<Sparkles size={15} />AI用プロンプトをコピー
		</button>
	</header>

	<main>
		<!-- フロー図は main 全体に敷き、各ペーンはすりガラスで上に重ねる -->
		<div class="canvas">
			{#if schema}
				<Graph
					{schema}
					{problems}
					{result}
					onmove={(moved) => {
						yamlText = moved.reduce((text, m) => setNodePos(text, m.id, m.pos), yamlText);
					}}
					onwhen={(index, when) => (yamlText = setEdgeWhen(yamlText, index, when))}
					onselect={revealNode}
					bind:selected={selectedNode}
					spotlight={spotUsers}
					{focus}
					{insets}
					onfield={(id, key, value) => (yamlText = setNodeField(yamlText, id, key, value))}
					onoptions={(id, options) => (yamlText = setNodeOptions(yamlText, id, options))}
					onrename={(oldId, newId) => {
						yamlText = renameNode(yamlText, oldId, newId);
						selectedNode = newId;
					}}
				/>
			{:else}
				<div class="empty">
					<TriangleAlert size={22} />
					<p>YAMLの書き方に誤りがあるため、図を表示できません。<br />下のスキーマを確認してください。</p>
				</div>
			{/if}
		</div>

		{#if schema}
			<ParamPanel
				{schema}
				onfield={(key, value) => (yamlText = setGraphField(yamlText, key, value))}
				onrename={(id) => (yamlText = renameGraph(yamlText, id))}
				onadd={(f) => (yamlText = addParam(yamlText, f))}
				onupdate={(oldName, f) => (yamlText = updateParam(yamlText, oldName, f))}
				onremove={(name) => (yamlText = removeParam(yamlText, name))}
				{spotlight}
				onspot={spot}
				onpick={pickNode}
			/>
		{:else}
			<aside class="side-empty glass">
				<p class="hint">スキーマを読み込めると、ここでグラフの設定とパラメーターを編集できます。</p>
			</aside>
		{/if}

		<section class="editor">
			<div class="panel graph-panel glass" bind:clientHeight={headH}>
				<div class="panel-head">
					<Workflow size={15} strokeWidth={2} />
					<h2 class="panel-title">フロー図</h2>
					{#if schema}
						<span class="hint">{schema.title ?? schema.id}</span>
					{/if}
					<span class="hint right">ドラッグで移動・ホイールでズーム</span>
				</div>
			</div>

			<div class="panel source glass" class:open={showYaml} bind:clientHeight={sourceH}>
				<div class="panel-head">
					<button class="toggle" aria-expanded={showYaml} onclick={() => (showYaml = !showYaml)}>
						<span class="chev" class:closed={!showYaml}><ChevronDown size={15} /></span>
						<FileCode size={15} strokeWidth={2} />
						<h2 class="panel-title">スキーマ(YAML)</h2>
					</button>
					<button
						class="chip {errorCount ? 'bad' : warnCount ? 'warn' : 'ok'}"
						onclick={() => (showProblems = !showProblems)}
						disabled={problems.length === 0}
						title={problems.length ? '内容を表示' : ''}
					>
						{#if problems.length === 0}
							<CircleCheck size={13} />問題なし
						{:else}
							<TriangleAlert size={13} />
							{errorCount ? `要修正 ${errorCount}` : ''}{errorCount && warnCount ? '・' : ''}{warnCount
								? `注意 ${warnCount}`
								: ''}
						{/if}
					</button>
				</div>
				{#if problems.length && (showProblems || errorCount > 0)}
					<ul class="problems">
						{#each problems as p, i (i)}
							<li class={p.level}>
								<span class="tag">{p.level === 'error' ? '要修正' : '注意'}</span>{p.message}
							</li>
						{/each}
					</ul>
				{/if}
				{#if showYaml}
					<div class="code"><YamlEditor bind:value={yamlText} {reveal} /></div>
				{/if}
			</div>
		</section>

		<section class="player glass" bind:clientWidth={playerW}>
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

	<footer>
		{#if schema}
			<span>{schema.nodes.length} ノード</span>
			<span>{schema.edges.length} 本の線</span>
			<span>{schema.params.length} パラメーター</span>
			<span class="right">バージョン <code>{schema.version}</code></span>
		{:else}
			<span>スキーマを読み込めません</span>
		{/if}
	</footer>
</div>

<style>
	.app {
		display: grid;
		grid-template-rows: auto 1fr auto;
		height: 100vh;
	}

	/* ---------------- ヘッダー */
	header {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 52px;
		padding: 0 14px;
		border-bottom: 1px solid var(--line);
		background: var(--surface);
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 9px;
	}
	.logo {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 8px;
		background: var(--accent);
		color: #fff;
	}
	h1 {
		margin: 0;
		font-size: 16px;
		font-weight: 700;
		letter-spacing: 0.01em;
	}
	.divider {
		width: 1px;
		height: 20px;
		margin: 0 10px;
		background: var(--line);
	}
	.file {
		font-size: 13px;
		font-weight: 500;
	}
	.state {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-left: 12px;
		color: var(--muted);
		font-size: 12px;
	}
	.state i {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: #b9c0cb;
	}
	.state.dirty {
		color: var(--warn);
	}
	.state.dirty i {
		background: var(--warn);
	}
	.notice {
		flex: 1;
		padding-right: 8px;
		color: var(--ok);
		font-size: 12px;
		text-align: right;
	}
	.menu-wrap {
		position: relative;
	}
	.menu-backdrop {
		position: fixed;
		inset: 0;
		z-index: 10;
	}
	.menu {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		z-index: 11;
		width: 320px;
		padding: 6px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		box-shadow: var(--shadow);
	}
	.menu button {
		display: flex;
		flex-direction: column;
		gap: 2px;
		width: 100%;
		padding: 9px 10px;
		border: none;
		border-radius: var(--radius-sm);
		background: none;
		text-align: left;
		cursor: pointer;
	}
	.menu button:hover {
		background: var(--accent-softer);
	}
	.menu strong {
		font-size: 13px;
	}
	.menu span {
		color: var(--muted);
		font-size: 11.5px;
		line-height: 1.5;
	}
	header .btn.soft {
		margin-left: 6px;
	}

	/* ---------------- 本体 */
	main {
		position: relative;
		display: grid;
		grid-template-columns: 288px minmax(0, 1fr) minmax(360px, 30%);
		min-height: 0;
	}
	/* フロー図は main 全体の一番下の層。ペーンの下にも続いて見える */
	.canvas {
		position: absolute;
		inset: 0;
		z-index: 0;
	}
	.side-empty {
		position: relative;
		z-index: 1;
		padding: 16px;
		border-right: 1px solid var(--glass-line);
	}
	/* 真ん中の列は、上の見出しと下のYAMLだけがペーン。間は図の操作をそのまま通す */
	.editor {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		min-height: 0;
		min-width: 0;
		pointer-events: none;
	}
	.panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		pointer-events: auto;
	}
	.graph-panel {
		flex: none;
	}
	.right {
		margin-left: auto;
	}
	.graph {
		flex: 1;
		min-height: 0;
	}
	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 100%;
		background: var(--canvas);
		color: var(--muted);
		text-align: center;
	}
	.empty p {
		margin: 0;
		line-height: 1.7;
	}

	/* ---------------- スキーマ */
	.source {
		flex: none;
		max-height: 46vh;
		border-top: 1px solid var(--glass-line);
	}
	.source.open {
		height: 38vh;
	}
	.toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0;
		border: none;
		background: none;
		cursor: pointer;
	}
	.chev {
		display: flex;
		color: var(--muted);
		transition: transform 0.15s;
	}
	.chev.closed {
		transform: rotate(-90deg);
	}
	.chip {
		margin-left: auto;
		border: none;
		cursor: pointer;
	}
	.chip:disabled {
		cursor: default;
	}
	.problems {
		flex: none;
		max-height: 30%;
		margin: 0;
		padding: 8px 14px;
		overflow: auto;
		list-style: none;
		border-bottom: 1px solid var(--glass-line);
		background: rgb(248 250 252 / 0.6);
		font-size: 12px;
		line-height: 1.5;
	}
	.problems li {
		display: flex;
		gap: 8px;
		padding: 3px 0;
	}
	.tag {
		flex: none;
		height: 18px;
		padding: 0 6px;
		border-radius: 4px;
		font-size: 10.5px;
		font-weight: 600;
		line-height: 18px;
	}
	.problems .error .tag {
		background: var(--danger-soft);
		color: var(--danger);
	}
	.problems .warning .tag {
		background: var(--warn-soft);
		color: var(--warn);
	}
	.code {
		flex: 1;
		min-height: 0;
	}

	/* ---------------- 回答 */
	.player {
		position: relative;
		z-index: 1;
		min-height: 0;
		border-left: 1px solid var(--glass-line);
	}

	/* ---------------- ステータスバー */
	footer {
		display: flex;
		align-items: center;
		gap: 16px;
		height: 28px;
		padding: 0 14px;
		border-top: 1px solid var(--line);
		background: var(--surface);
		color: var(--muted);
		font-size: 11.5px;
	}
</style>
