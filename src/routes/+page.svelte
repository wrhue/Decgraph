<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import FileCode from '@lucide/svelte/icons/file-code';
	import LayoutTemplate from '@lucide/svelte/icons/layout-template';
	import Copy from '@lucide/svelte/icons/copy';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Download from '@lucide/svelte/icons/download';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import Menu from '@lucide/svelte/icons/menu';
	import Settings from '@lucide/svelte/icons/settings';
	import AppPage from '#lib/components/AppPage.svelte';
	import PanelBottomClose from '@lucide/svelte/icons/panel-bottom-close';
	import PanelBottomOpen from '@lucide/svelte/icons/panel-bottom-open';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import PanelLeftOpen from '@lucide/svelte/icons/panel-left-open';
	import PanelRightOpen from '@lucide/svelte/icons/panel-right-open';
	import Resizer from '#lib/components/Resizer.svelte';
	import Save from '@lucide/svelte/icons/save';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Workflow from '@lucide/svelte/icons/workflow';
	import FlaskConical from '@lucide/svelte/icons/flask-conical';
	import PencilRuler from '@lucide/svelte/icons/pencil-ruler';
	import TestPanel from '#lib/components/TestPanel.svelte';
	import TestResult from '#lib/components/TestResult.svelte';
	import { appendTest, parseTests, runTest, type TestRun } from '#lib/core/testcase.ts';
	import ParamPanel from '#lib/components/ParamPanel.svelte';
	import YamlEditor from '#lib/components/YamlEditor.svelte';
	import { AI_PROMPTS } from '#lib/prompts/index.ts';
	import Graph from '#lib/components/Graph.svelte';
	import PlayPane from '#lib/components/PlayPane.svelte';
	import { currentParams, walkForm, walkStep, type AnswerMode } from '#lib/core/play.ts';
	import { hasErrors, parseSchema, refUsers, type NamedRef } from '#lib/core/schema.ts';
	import type { Value } from '#lib/core/types.ts';
	import {
		addParam,
		removeParam,
		renameGraph,
		renameInTests,
		setEdgeWhen,
		setGraphField,
		locateNode,
		renameNode,
		setNodeField,
		setNodeOptions,
		setNodePos,
		updateParam,
		type Renamed
	} from '#lib/core/yaml-edit.ts';
	import { openYaml, saveYamlAs, writeYaml } from '#lib/file.ts';
	import { TEMPLATES, type Template } from '#lib/templates/index.ts';

	// --- スキーマ(YAMLテキストが唯一の正)
	let yamlText = $state(TEMPLATES[0].yaml);
	let savedText = $state(TEMPLATES[0].yaml);
	let file = $state.raw<{ name: string; handle: FileSystemFileHandle | null } | null>(null);
	let templateName = $state(TEMPLATES[0].name);
	let showPrompt = $state(false);
	// AI用プロンプトの種類(相手のAIの強さ)。次に開いたときも同じものを選ぶ
	const PROMPT_STORE = 'decgraph.prompt';
	let promptKind = $state(
		AI_PROMPTS.find((p) => p.id === (typeof localStorage === 'undefined' ? null : localStorage.getItem(PROMPT_STORE)))?.id ?? 'chat'
	);
	const aiPrompt = $derived(AI_PROMPTS.find((p) => p.id === promptKind)!);
	$effect(() => localStorage.setItem(PROMPT_STORE, promptKind));
	let showTemplates = $state(false);
	let showMenu = $state(false);
	/** 設定・ドキュメントの画面。エディタの上に重ねて開く */
	let appPage = $state<'settings' | 'docs' | null>(null);
	function openPage(page: 'settings' | 'docs') {
		showMenu = false;
		appPage = page;
	}
	const dirty = $derived(yamlText !== savedText);

	// --- 編集モードとテストモード。テストモードでは、左にテスト一覧、下にテストケースYAML、右にテスト結果を出す
	let mode = $state<'edit' | 'test'>('edit');
	const emptyTests = (text: string) => `schema: ${parseSchema(text).schema?.id ?? 'schema'}\ntests: []\n`;
	let testText = $state(TEMPLATES[0].tests);
	let savedTestText = $state(TEMPLATES[0].tests);
	let testFile = $state.raw<{ name: string; handle: FileSystemFileHandle | null } | null>(null);
	const testDirty = $derived(testText !== savedTestText);
	const testParsed = $derived(parseTests(testText));
	let testRuns = $state.raw<TestRun[] | null>(null);
	let ranWith = $state.raw<{ schema: string; tests: string } | null>(null);
	let selectedTest = $state<number | null>(null);
	let testReveal = $state.raw<{ from: number; to: number; seq: number } | null>(null);
	/** テストの数が変わったら、前の結果はどのテストのものか分からないので見せない */
	const runs = $derived(testRuns && testRuns.length === testParsed.tests.length ? testRuns : null);
	const stale = $derived(!!ranWith && (ranWith.schema !== yamlText || ranWith.tests !== testText));
	const selectedRun = $derived(selectedTest !== null ? (runs?.[selectedTest] ?? null) : null);

	const parsed = $derived(parseSchema(yamlText));
	const schema = $derived(parsed.schema);
	const problems = $derived(parsed.problems);
	const errorCount = $derived(problems.filter((p) => p.level === 'error').length);
	const warnCount = $derived(problems.length - errorCount);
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
		layout.yamlOpen = true;
		reveal = { ...at, seq: ++seq };
	}
	/** 一覧から選んだノードを、図でも選んで画面に収め、YAMLでも表示する */
	function pickNode(id: string) {
		selectedNode = id;
		focus = { ids: [id], seq: ++seq };
		revealNode(id);
	}

	/** YAMLのペーンを最大化して、図と左右のペーンを隠している(保存はしない一時的な表示) */
	let yamlFull = $state(false);
	function toggleYamlMax() {
		yamlFull = !yamlFull;
		if (yamlFull) {
			layout.yamlOpen = true;
			playFull = false;
		}
	}
	/** 回答ページだけを表示している(図・YAML・回答YAMLを隠す。保存はしない一時的な表示) */
	let playFull = $state(false);
	function togglePlayFull() {
		playFull = !playFull;
		if (playFull) {
			layout.playerOpen = true;
			yamlFull = false;
		}
	}

	// --- 実際に測ったペーンの大きさ
	let headH = $state(0);
	let sourceH = $state(0);
	let playerW = $state(0);
	let editorH = $state(0);
	let innerW = $state(1280);

	// --- ペーンの大きさと開閉(次に開いたときも同じにする)
	const STRIP = 44;
	const LAYOUT_STORE = 'decgraph.layout';
	const DEFAULT_LAYOUT = { side: 288, sideOpen: true, player: 440, playerOpen: true, yaml: 340, yamlOpen: true };
	const layout = $state({ ...DEFAULT_LAYOUT });
	try {
		const v = JSON.parse(localStorage.getItem(LAYOUT_STORE) ?? 'null');
		if (v && typeof v === 'object')
			for (const k of Object.keys(DEFAULT_LAYOUT) as (keyof typeof DEFAULT_LAYOUT)[])
				if (typeof v[k] === typeof DEFAULT_LAYOUT[k]) (layout as Record<string, unknown>)[k] = v[k];
	} catch {
		// 壊れた値は無視して既定の配置にする
	}
	$effect(() => {
		const json = JSON.stringify(layout);
		try {
			localStorage.setItem(LAYOUT_STORE, json);
		} catch {
			// 保存できない環境(容量切れ・保存を禁じた設定)でも、画面はそのまま使えるようにする
		}
	});
	/**
	 * 図の列が FLOW_MIN より狭くならないよう、左右のペーンの最大幅を画面幅から決める。
	 * 広い画面で保存した幅のまま狭い画面で開いても、図が潰れないようにここで切り詰める。
	 */
	const SIDE_MIN = 220;
	const PLAYER_MIN = 320;
	const FLOW_MIN = 240;
	const YAML_MIN = 160;
	const playerMax = () => Math.max(PLAYER_MIN, innerW - FLOW_MIN - (layout.sideOpen ? SIDE_MIN : STRIP));
	const playerColW = $derived(layout.playerOpen ? Math.min(layout.player, playerMax()) : STRIP);
	const sideMax = () => Math.max(SIDE_MIN, innerW - FLOW_MIN - playerColW);
	const sideW = $derived(layout.sideOpen ? Math.min(layout.side, sideMax()) : STRIP);
	/** YAML は、上の見出しとの間に図が見える余白を残す */
	const yamlMax = () => Math.max(YAML_MIN, editorH - headH - 120);
	/** 図の上に重なるペーンの大きさ(全体表示や浮きパネルをその内側に収める) */
	const insets = $derived({ top: headH, right: playerW, bottom: sourceH, left: sideW });

	// --- 変数・パラメーターの注目(使っているノードを図で光らせる)
	let spotlight = $state.raw<NamedRef | null>(null);
	/** 注目中のものが改名・削除されて無くなったら、注目していない扱いにする(図が全部薄くなるのを防ぐ) */
	const spotTarget = $derived.by(() => {
		const t = spotlight;
		if (!t || !schema) return null;
		return (t.kind === 'var' ? schema.vars : schema.params).some((x) => x.name === t.name) ? t : null;
	});
	const spotUsers = $derived(schema && spotTarget ? refUsers(schema, spotTarget) : null);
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

	const testBlocked = $derived(
		!schema || hasErrors(problems)
			? 'スキーマに要修正の問題があるため、実行できません。'
			: testParsed.problems.length
				? 'テストケースYAMLに問題があります(下の欄を確認してください)。'
				: testParsed.schemaId && testParsed.schemaId !== schema.id
					? `テストケースの schema(${testParsed.schemaId})が、開いているスキーマの id(${schema.id})と違います。`
					: null
	);
	function runTests() {
		if (!schema || testBlocked) return;
		testRuns = testParsed.tests.map((t) => runTest(schema, t));
		ranWith = { schema: yamlText, tests: testText };
		// まだ何も選んでいなければ、最初に失敗したテスト(なければ先頭)を見せる
		if (selectedTest === null || selectedTest >= testRuns.length) {
			const failed = testRuns.findIndex((r) => !r.ok);
			selectTest(failed >= 0 ? failed : 0);
		} else selectTest(selectedTest);
	}
	/** テストを選ぶ。YAMLのその行へ飛び、実行済みなら通った道を図に収める */
	function selectTest(i: number) {
		if (!testParsed.tests[i]) return;
		selectedTest = i;
		const range = testParsed.tests[i].range;
		if (range && layout.yamlOpen) testReveal = { ...range, seq: ++seq };
		const run = runs?.[i] ?? testRuns?.[i];
		if (run) focus = { ids: run.walk.visited, seq: ++seq };
	}
	function addTest() {
		if (!schema || !result) return;
		const name = `回答 ${testParsed.tests.length + 1}${result.outcome ? `(${result.outcome.label?.replace(/\{\{.*?\}\}/g, '…') ?? result.outcome.id})` : ''}`;
		try {
			testText = appendTest(testText, schema, name, params, result);
			flash(`テストケース「${name}」を追加しました。テストモードで確かめられます`);
		} catch (e) {
			flash(e instanceof Error ? e.message : String(e));
		}
	}

	// --- 再生
	let started = $state(false);
	let startParams = $state.raw<Record<string, Value>>({});
	/** 回答の途中でパラメーターを足したり変えたりしても、今のスキーマに合う値にする */
	const params = $derived(schema ? currentParams(schema, startParams) : startParams);
	let answers = $state<Record<string, Value>>({});
	let step = $state(0);
	/** 回答のしかた。一画面(form)が既定 */
	const ANSWER_MODE_STORE = 'decgraph.answer-mode';
	let answerMode = $state<AnswerMode>(
		typeof localStorage !== 'undefined' && localStorage.getItem(ANSWER_MODE_STORE) === 'step' ? 'step' : 'form'
	);
	$effect(() => localStorage.setItem(ANSWER_MODE_STORE, answerMode));
	const result = $derived(
		schema && started && !hasErrors(problems)
			? answerMode === 'form'
				? walkForm(schema, params, answers)
				: walkStep(schema, params, answers, step)
			: null
	);
	function setAnswerMode(m: AnswerMode) {
		// 一問ずつに切り替えるときは、一画面で出ていた設問の次から続ける(まだ答えていない設問があれば、walkStep がそこで止める)
		if (m === 'step' && answerMode === 'form') step = result?.answered.length ?? 0;
		answerMode = m;
	}

	function restart() {
		started = false;
		answers = {};
		step = 0;
	}

	/**
	 * スキーマの中の名前を変える。このスキーマのテストケースYAMLに書いてある同じ名前も書き換える
	 * (別のスキーマのテストを開いているときは触らない)
	 */
	function rename(nextYaml: string, r: Renamed) {
		if (r.from === r.to || nextYaml === yamlText) return;
		const mine = !testParsed.schemaId || testParsed.schemaId === schema?.id;
		yamlText = nextYaml;
		if (!mine) return;
		const next = renameInTests(testText, r);
		if (next === testText) return;
		// まだ何も書いていないテストは、書き換えても「未保存の変更」にしない
		if (!testDirty && !testFile && !testParsed.tests.length) savedTestText = next;
		else flash(`テストケースの「${r.from}」も「${r.to}」に書き換えました`);
		testText = next;
	}

	/** 別のスキーマに入れ替える。前のスキーマの選択・注目・回答・テストは持ち越さない */
	function load(text: string, opened: typeof file, tests = emptyTests(text)) {
		yamlText = savedText = text;
		file = opened;
		selectedNode = null;
		spotlight = null;
		restart();
		testText = savedTestText = tests;
		testFile = null;
		testRuns = ranWith = null;
		selectedTest = null;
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

	// --- ファイル(テストモードでは、開く・保存はテストケースYAMLが対象)
	const anyDirty = $derived(dirty || testDirty);
	const LOSE = '保存していない変更があります(スキーマまたはテストケース)。破棄して';
	const open = () =>
		guard(async () => {
			if (mode === 'test') {
				if (testDirty && !confirm('保存していないテストケースの変更があります。破棄して別のファイルを開きますか?')) return;
				const opened = await openYaml();
				if (!opened) return;
				testText = savedTestText = opened.text;
				testFile = { name: opened.name, handle: opened.handle };
				testRuns = ranWith = null;
				selectedTest = null;
				return;
			}
			if (anyDirty && !confirm(`${LOSE}別のファイルを開きますか?`)) return;
			const opened = await openYaml();
			if (!opened) return;
			load(opened.text, { name: opened.name, handle: opened.handle });
		});

	function useTemplate(t: Template) {
		showTemplates = false;
		if (anyDirty && !confirm(`${LOSE}テンプレートを開きますか?`)) return;
		load(t.yaml, null, t.tests);
		templateName = t.name;
	}

	const saveTestsAs = () =>
		guard(async () => {
			const text = testText;
			const saved = await saveYamlAs(text, testFile?.name ?? `${schema?.id || 'schema'}.tests.yaml`);
			if (!saved) return;
			testFile = saved;
			savedTestText = text;
			flash(`${saved.name} を保存しました`);
		});
	const saveTests = () => {
		const handle = testFile?.handle;
		if (!handle) return saveTestsAs();
		return guard(async () => {
			// 書き込みを待つ間に入力した分を「保存済み」にしない
			const text = testText;
			await writeYaml(handle, text);
			savedTestText = text;
			flash(`${testFile?.name} を上書き保存しました`);
		});
	};

	const saveSchemaAs = () =>
		guard(async () => {
			const text = yamlText;
			const saved = await saveYamlAs(text, file?.name ?? `${schema?.id || 'schema'}.yaml`);
			if (!saved) return;
			file = saved;
			savedText = text;
			flash(`${saved.name} を保存しました`);
		});

	const saveSchema = () => {
		const handle = file?.handle;
		if (!handle) return saveSchemaAs();
		return guard(async () => {
			const text = yamlText;
			await writeYaml(handle, text);
			savedText = text;
			flash(`${file?.name} を上書き保存しました`);
		});
	};
	const save = () => (mode === 'test' ? saveTests() : saveSchema());
	const saveAs = () => (mode === 'test' ? saveTestsAs() : saveSchemaAs());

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
	bind:innerWidth={innerW}
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			if (showMenu || showTemplates || showPrompt) showMenu = showTemplates = showPrompt = false;
			// エディタの検索パネルなどが Esc を使ったときは戻さない
			else if (yamlFull && !appPage && !e.defaultPrevented) yamlFull = false;
			else if (playFull && !appPage && !e.defaultPrevented) playFull = false;
			else if (spotlight && !appPage) spotlight = null;
		}
		if ((e.ctrlKey || e.metaKey) && e.key === 's') {
			e.preventDefault();
			save();
		}
	}}
	onbeforeunload={(e) => {
		if (anyDirty) e.preventDefault();
	}}
/>

<div class="app">
	<header>
		<div class="brand">
			<span class="logo"><Workflow size={17} strokeWidth={2.2} /></span>
			<h1>Decgraph</h1>
		</div>
		<span class="divider"></span>
		<div class="modes" role="radiogroup" aria-label="モード">
			<button role="radio" aria-checked={mode === 'edit'} onclick={() => (mode = 'edit')}>
				<PencilRuler size={14} />編集
			</button>
			<button role="radio" aria-checked={mode === 'test'} onclick={() => (mode = 'test')}>
				<FlaskConical size={14} />テスト
			</button>
		</div>
		{#if mode === 'test'}
			<span class="file">{testFile?.name ?? `テストケース: ${file?.name ?? templateName}`}</span>
			<span class="state" class:dirty={testDirty}>
				<i></i>{testDirty ? '未保存の変更があります' : testFile ? '保存済み' : '未保存'}
			</span>
		{:else}
			<span class="file">{file?.name ?? `テンプレート: ${templateName}`}</span>
			<span class="state" class:dirty>
				<i></i>{dirty ? '未保存の変更があります' : file ? '保存済み' : '未保存'}
			</span>
		{/if}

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
		<button class="btn ghost" onclick={open} title={mode === 'test' ? 'テストケースYAMLを開く' : 'スキーマYAMLを開く'}>
			<FolderOpen size={15} />開く
		</button>
		<button
			class="btn ghost"
			onclick={save}
			disabled={mode === 'test' ? !testDirty && !!testFile : !dirty && !!file}
			title={mode === 'test' ? 'テストケースYAMLを保存(Ctrl+S)' : 'スキーマYAMLを保存(Ctrl+S)'}
		>
			<Save size={15} />保存
		</button>
		<button class="btn ghost" onclick={saveAs}>別名で保存</button>
		<!-- 押してすぐコピーせず、中身を見せてからコピーする -->
		<div class="menu-wrap">
			<button
				class="btn soft"
				aria-expanded={showPrompt}
				aria-haspopup="dialog"
				onclick={() => (showPrompt = !showPrompt)}
				title="ChatGPTなどに貼り付けると、スキーマYAMLを書いてもらえます"
			>
				<Sparkles size={15} />AI用プロンプト<ChevronDown size={14} />
			</button>
			{#if showPrompt}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="menu-backdrop" onclick={() => (showPrompt = false)}></div>
				<div
					class="menu prompt-menu"
					role="dialog"
					aria-label="AI用プロンプト"
					tabindex="-1"
					onkeydown={(e) => e.key === 'Escape' && (showPrompt = false)}
				>
					<p class="prompt-note">
						AI にこの文を貼り付け、続けて作りたい質問の流れや仕様書を渡すと、スキーマYAMLを書いてもらえます。使う AI に合わせて選んでください。
					</p>
					<div class="prompt-kinds" role="radiogroup" aria-label="プロンプトの種類">
						{#each AI_PROMPTS as p (p.id)}
							<button
								class="prompt-kind"
								class:active={p.id === promptKind}
								role="radio"
								aria-checked={p.id === promptKind}
								onclick={() => (promptKind = p.id)}
							>
								<strong>{p.name}</strong>
								<span>{p.target}</span>
							</button>
						{/each}
					</div>
					<p class="prompt-note">{aiPrompt.note}</p>
					<textarea class="field prompt-text mono" readonly value={aiPrompt.text} aria-label="プロンプトの本文"></textarea>
					<div class="prompt-foot">
						<span class="prompt-size">{aiPrompt.text.split('\n').length} 行・{aiPrompt.text.length.toLocaleString()} 文字</span>
						<button class="btn ghost" onclick={() => (showPrompt = false)}>閉じる</button>
						<button
							class="btn primary"
							onclick={() => {
								copy(aiPrompt.text, `AI用プロンプト(${aiPrompt.name})`);
								showPrompt = false;
							}}
						>
							<Copy size={14} />コピー
						</button>
					</div>
				</div>
			{/if}
		</div>
		<!-- 設定・ドキュメントへの入口 -->
		<div class="menu-wrap">
			<button
				class="btn ghost icon nav-toggle"
				aria-expanded={showMenu}
				aria-haspopup="menu"
				aria-label="メニュー"
				title="設定・ドキュメント"
				onclick={() => (showMenu = !showMenu)}
			>
				<Menu size={17} />
			</button>
			{#if showMenu}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="menu-backdrop" onclick={() => (showMenu = false)}></div>
				<div class="menu nav-menu" role="menu">
					<button role="menuitem" onclick={() => openPage('settings')}><Settings size={15} />設定</button>
					<button role="menuitem" onclick={() => openPage('docs')}><BookOpen size={15} />ドキュメント</button>
					{#if !__SINGLE__}
						<!-- デプロイのたびに最新でビルドして build/decgraph.html に置いている(scripts/deploy.mjs)。
						     Cloudflare は .html を拡張子なしの URL へ転送するので、はじめからそちらを指す -->
						<a
							role="menuitem"
							href="/decgraph"
							download="decgraph.html"
							title="JS・CSSを埋め込んだ1枚のHTML。ダブルクリックで開くだけで、オフラインでも動きます"
							onclick={() => (showMenu = false)}
						>
							<Download size={15} />単一HTML版をダウンロード
						</a>
					{/if}
				</div>
			{/if}
		</div>
	</header>

	{#if appPage}
		<AppPage page={appPage} onclose={() => (appPage = null)} />
	{/if}

	<main style:--side-w="{sideW}px" style:--player-w="{playerColW}px" class:yaml-max={yamlFull} class:play-max={playFull && mode !== 'test'}>
		<!-- フロー図は main 全体に敷き、各ペーンはすりガラスで上に重ねる -->
		<div class="canvas">
			{#if schema}
				<Graph
					{schema}
					{problems}
					result={mode === 'test' ? (selectedRun?.walk ?? null) : result}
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
					onrename={(oldId, newId) => rename(renameNode(yamlText, oldId, newId), { kind: 'node', from: oldId, to: newId })}
				/>
			{:else}
				<div class="empty">
					<TriangleAlert size={22} />
					<p>YAMLの書き方に誤りがあるため、図を表示できません。<br />下のスキーマを確認してください。</p>
				</div>
			{/if}
		</div>

		<div class="side" class:closed={!layout.sideOpen}>
			{#if layout.sideOpen}
				<Resizer
					edge="right"
					bind:value={layout.side}
					min={SIDE_MIN}
					max={sideMax}
					reset={DEFAULT_LAYOUT.side}
					label="グラフパネルの幅"
				/>
			{:else}
				<button class="reopen" onclick={() => (layout.sideOpen = true)} title="左のペーンを開く" aria-label="左のペーンを開く">
					<PanelLeftOpen size={16} />
					<span>{mode === 'test' ? 'テスト' : 'グラフ'}</span>
				</button>
			{/if}
			<div class="side-body" hidden={!layout.sideOpen}>
				{#if mode === 'test'}
					<TestPanel
						tests={testParsed.tests}
						{runs}
						{stale}
						blocked={testBlocked}
						selected={selectedTest}
						onrun={runTests}
						onselect={selectTest}
						oncollapse={() => (layout.sideOpen = false)}
					/>
				{:else if schema}
					<ParamPanel
						{schema}
						onfield={(key, value) => (yamlText = setGraphField(yamlText, key, value))}
						onrename={(id) => rename(renameGraph(yamlText, id), { kind: 'graph', from: schema.id, to: id })}
						onadd={(f) => (yamlText = addParam(yamlText, f))}
						onupdate={(oldName, f) => {
							const next = updateParam(yamlText, oldName, f);
							if (f.name === oldName) yamlText = next;
							else rename(next, { kind: 'param', from: oldName, to: f.name });
						}}
						onremove={(name) => (yamlText = removeParam(yamlText, name))}
						spotlight={spotTarget}
						onspot={spot}
						onpick={pickNode}
						oncollapse={() => (layout.sideOpen = false)}
					/>
				{:else}
					<aside class="side-empty glass">
						<p class="hint">スキーマを読み込めると、ここでグラフの設定とパラメーターを編集できます。</p>
					</aside>
				{/if}
			</div>
		</div>

		<section class="editor" bind:clientHeight={editorH}>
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

			<div
				class="panel source glass"
				class:open={layout.yamlOpen}
				style:height={layout.yamlOpen && !yamlFull ? `${Math.min(layout.yaml, yamlMax())}px` : null}
				bind:clientHeight={sourceH}
			>
				{#if layout.yamlOpen && !yamlFull}
					<Resizer
						edge="top"
						bind:value={layout.yaml}
						min={YAML_MIN}
						max={yamlMax}
						reset={DEFAULT_LAYOUT.yaml}
						label="スキーマYAMLの高さ"
					/>
				{/if}
				<div class="panel-head">
					<button class="toggle" aria-expanded={layout.yamlOpen} onclick={() => (layout.yamlOpen = !layout.yamlOpen)}>
						<span class="chev" class:closed={!layout.yamlOpen}><ChevronDown size={15} /></span>
						<FileCode size={15} strokeWidth={2} />
						<h2 class="panel-title">{mode === 'test' ? 'テストケース(YAML)' : 'スキーマ(YAML)'}</h2>
					</button>
					{#if mode === 'test'}
						<span class="chip {testParsed.problems.length ? 'bad' : 'ok'}">
							{#if testParsed.problems.length}<TriangleAlert size={13} />要修正 {testParsed.problems.length}{:else}<CircleCheck
									size={13}
								/>{testParsed.tests.length} 件{/if}
						</span>
					{:else}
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
					{/if}
					<button
						class="btn ghost icon pane-toggle"
						onclick={toggleYamlMax}
						title={yamlFull ? '元の大きさに戻す(Esc)' : 'YAMLを最大化'}
						aria-label={yamlFull ? '元の大きさに戻す' : 'YAMLを最大化'}
						aria-pressed={yamlFull}
					>
						{#if yamlFull}<Minimize2 size={15} />{:else}<Maximize2 size={15} />{/if}
					</button>
					{#if !yamlFull}
					<button
						class="btn ghost icon pane-toggle"
						onclick={() => (layout.yamlOpen = !layout.yamlOpen)}
						title={layout.yamlOpen ? 'スキーマYAMLを畳む' : 'スキーマYAMLを開く'}
						aria-label={layout.yamlOpen ? 'スキーマYAMLを畳む' : 'スキーマYAMLを開く'}
					>
						{#if layout.yamlOpen}<PanelBottomClose size={15} />{:else}<PanelBottomOpen size={15} />{/if}
					</button>
					{/if}
				</div>
				{#if mode === 'test'}
					{#if testParsed.problems.length}
						<ul class="problems">
							{#each testParsed.problems as m, i (i)}
								<li class="error"><span class="tag">要修正</span>{m}</li>
							{/each}
						</ul>
					{/if}
				{:else if problems.length && (showProblems || errorCount > 0)}
					<ul class="problems">
						{#each problems as p, i (i)}
							<li class={p.level}>
								<span class="tag">{p.level === 'error' ? '要修正' : '注意'}</span>{p.message}
							</li>
						{/each}
					</ul>
				{/if}
				{#if layout.yamlOpen}
					{#if mode === 'test'}
						<div class="code"><YamlEditor bind:value={testText} reveal={testReveal} /></div>
					{:else}
						<div class="code"><YamlEditor bind:value={yamlText} {reveal} /></div>
					{/if}
				{/if}
			</div>
		</section>

		<section class="player glass" class:closed={!layout.playerOpen} bind:clientWidth={playerW}>
			{#if layout.playerOpen}
				<Resizer
					edge="left"
					bind:value={layout.player}
					min={PLAYER_MIN}
					max={playerMax}
					reset={DEFAULT_LAYOUT.player}
					label="回答ペーンの幅"
				/>
			{:else}
				<button class="reopen" onclick={() => (layout.playerOpen = true)} title="右のペーンを開く" aria-label="右のペーンを開く">
					<PanelRightOpen size={16} />
					<span>{mode === 'test' ? 'テスト結果' : '回答'}</span>
				</button>
			{/if}
			<div class="player-body" hidden={!layout.playerOpen}>
				{#if mode === 'test'}
					<TestResult
						{schema}
						test={selectedTest !== null ? (testParsed.tests[selectedTest] ?? null) : null}
						run={selectedRun}
						{stale}
						oncollapse={() => (layout.playerOpen = false)}
					/>
				{:else}
				<PlayPane
					{schema}
					{problems}
					{params}
					{answers}
					{result}
					onstart={(p) => {
						startParams = p;
						answers = {};
						step = 0;
						started = true;
					}}
					onanswer={(id, value) => {
						answers[id] = value;
						if (answerMode === 'step') step = (result?.answered.length ?? 0) + 1;
					}}
					mode={answerMode}
					onmode={setAnswerMode}
					full={playFull}
					onfull={togglePlayFull}
					onjump={(n) => (step = n)}
					onrestart={restart}
					onsave={saveAnswers}
					oncopy={(yaml) => copy(yaml, '回答YAML')}
					oncollapse={() => (layout.playerOpen = false)}
					onaddtest={addTest}
				/>
				{/if}
			</div>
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
	/* 編集モードとテストモードの切り替え */
	.modes {
		display: flex;
		flex: none;
		gap: 2px;
		padding: 2px;
		border-radius: 8px;
		background: var(--track);
	}
	.modes button {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 26px;
		padding: 0 10px;
		border: none;
		border-radius: 6px;
		background: none;
		color: var(--text-2);
		font-size: 12.5px;
		cursor: pointer;
	}
	.modes button:hover {
		color: var(--text);
	}
	.modes button[aria-checked='true'] {
		background: var(--surface);
		color: var(--accent);
		font-weight: 600;
		box-shadow: var(--shadow-sm);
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
		background: var(--track);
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
	.menu > button,
	.menu > a {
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
	.menu > a {
		color: inherit;
		text-decoration: none;
	}
	.menu > button:hover,
	.menu > a:hover {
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
	.nav-toggle {
		width: 32px;
		height: 32px;
		margin-left: 4px;
		color: var(--text-2);
	}
	.nav-menu {
		width: 230px;
	}
	.nav-menu > button,
	.nav-menu > a {
		flex-direction: row;
		align-items: center;
		gap: 10px;
		color: var(--text);
	}
	.prompt-menu {
		display: flex;
		flex-direction: column;
		gap: 8px;
		width: min(620px, calc(100vw - 28px));
		padding: 12px;
	}
	.prompt-note {
		margin: 0;
		color: var(--text-2);
		font-size: 12px;
		line-height: 1.5;
	}
	.prompt-kinds {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 6px;
	}
	.prompt-kind {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 7px 9px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--surface);
		color: var(--text-2);
		text-align: left;
		cursor: pointer;
	}
	.prompt-kind strong {
		color: var(--text);
		font-size: 12.5px;
	}
	.prompt-kind span {
		font-size: 11px;
		line-height: 1.4;
	}
	.prompt-kind.active {
		border-color: var(--accent);
		box-shadow: 0 0 0 1px var(--accent);
		background: var(--accent-soft);
	}
	.prompt-text {
		height: min(46vh, 420px);
		padding: 8px 10px;
		resize: vertical;
		background: var(--surface-2);
		font-size: 11.5px;
		line-height: 1.5;
		white-space: pre;
	}
	.prompt-foot {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.prompt-size {
		margin-right: auto;
		color: var(--muted);
		font-size: 11.5px;
	}

	/* ---------------- 本体 */
	main {
		position: relative;
		display: grid;
		grid-template-columns: var(--side-w) minmax(0, 1fr) var(--player-w);
		min-height: 0;
	}
	/* フロー図は main 全体の一番下の層。ペーンの下にも続いて見える */
	.canvas {
		position: absolute;
		inset: 0;
		z-index: 0;
	}
	/* 左の列: グラフパネル(畳むと細い帯) */
	.side {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
	}
	.side.closed {
		border-right: 1px solid var(--glass-line);
		background: var(--glass);
		-webkit-backdrop-filter: var(--glass-blur);
		backdrop-filter: var(--glass-blur);
	}
	.side-body {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	.side-body[hidden] {
		display: none;
	}
	.side-body > :global(*) {
		flex: 1;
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

	/* YAMLの最大化: 図と左右のペーンを隠し、YAMLのペーンだけで本体を埋める */
	main.yaml-max {
		grid-template-columns: minmax(0, 1fr);
	}
	main.yaml-max > :global(:not(.editor)) {
		display: none;
	}
	main.yaml-max .graph-panel {
		display: none;
	}
	main.yaml-max .source {
		flex: 1;
		border-top: none;
		background: var(--surface, var(--canvas));
	}
	main.yaml-max .source :global(.cm-editor) {
		font-size: 14px;
	}

	/* 回答ページだけを表示: 図と左のペーン・YAMLを隠し、回答のペーンで本体を埋める */
	main.play-max {
		grid-template-columns: minmax(0, 1fr);
	}
	main.play-max > :global(:not(.player)) {
		display: none;
	}
	main.play-max .player {
		border-left: none;
		background: var(--canvas);
	}
	main.play-max .player > :global(:not(.player-body)) {
		display: none;
	}

	/* ---------------- スキーマ */
	.source {
		position: relative;
		flex: none;
		border-top: 1px solid var(--glass-line);
	}
	.pane-toggle {
		width: 28px;
		height: 28px;
		margin-left: 4px;
		color: var(--muted);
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
		background: var(--tint);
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
	.player-body {
		height: 100%;
		min-height: 0;
	}
	.player-body[hidden] {
		display: none;
	}
	/* 畳んだときは縦長の細い帯 */
	.reopen {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		width: 100%;
		height: 100%;
		padding: 12px 0;
		border: none;
		background: none;
		color: var(--text-2);
		font-size: 12.5px;
		font-weight: 600;
		cursor: pointer;
	}
	.reopen span {
		writing-mode: vertical-rl;
		letter-spacing: 0.2em;
	}
	.reopen:hover {
		background: var(--accent-softer);
		color: var(--accent);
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
