<script lang="ts">
	import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
	import { yaml } from '@codemirror/lang-yaml';
	import { indentUnit, syntaxHighlighting } from '@codemirror/language';
	import { EditorState, StateEffect, StateField, type Range } from '@codemirror/state';
	import {
		Decoration,
		type DecorationSet,
		EditorView,
		drawSelection,
		highlightActiveLine,
		highlightActiveLineGutter,
		keymap,
		lineNumbers
	} from '@codemirror/view';
	import { yamlHighlight } from '#lib/yaml-style.ts';
	import { onMount } from 'svelte';

	let {
		value = $bindable(),
		reveal = null
	}: {
		value: string;
		/** この範囲へスクロールして光らせる。seq を変えると同じ範囲でもう一度 */
		reveal?: { from: number; to: number; seq: number } | null;
	} = $props();

	const setFlash = StateEffect.define<DecorationSet>();
	const flash = StateField.define<DecorationSet>({
		create: () => Decoration.none,
		update(deco, tr) {
			for (const e of tr.effects) if (e.is(setFlash)) return e.value;
			return deco.map(tr.changes);
		},
		provide: (f) => EditorView.decorations.from(f)
	});
	const flashLine = Decoration.line({ class: 'cm-revealed' });

	let host: HTMLDivElement;
	let view: EditorView | undefined;

	const theme = EditorView.theme({
		'&': { height: '100%', fontSize: '12.5px', backgroundColor: 'transparent' },
		'&.cm-focused': { outline: 'none' },
		'.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.65' },
		'.cm-content': { padding: '8px 0', caretColor: 'var(--accent)' },
		'.cm-gutters': {
			backgroundColor: 'transparent',
			color: 'var(--gutter)',
			border: 'none',
			paddingLeft: '6px'
		},
		'.cm-activeLine': { backgroundColor: 'var(--accent-softer)' },
		'.cm-revealed': { animation: 'dg-reveal 2.4s ease-out' },
		'.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--muted)' },
		'&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
			backgroundColor: 'var(--selection) !important'
		}
	});

	onMount(() => {
		view = new EditorView({
			parent: host,
			state: EditorState.create({
				doc: value,
				extensions: [
					lineNumbers(),
					highlightActiveLine(),
					highlightActiveLineGutter(),
					drawSelection(),
					history(),
					indentUnit.of('  '),
					EditorState.tabSize.of(2),
					keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
					yaml(),
					syntaxHighlighting(yamlHighlight),
					flash,
					theme,
					EditorView.contentAttributes.of({ 'aria-label': 'スキーマYAML', spellcheck: 'false' }),
					EditorView.updateListener.of((u) => {
						if (u.docChanged) value = u.state.doc.toString();
					})
				]
			})
		});
		return () => view?.destroy();
	});

	// 外(ドラッグ、条件ビルダー、ファイルを開く)からの変更は、変わった範囲だけ差し替えて
	// カーソル位置とスクロールを保つ
	$effect(() => {
		const next = value;
		if (!view) return;
		const cur = view.state.doc.toString();
		if (next === cur) return;
		let start = 0;
		while (start < cur.length && start < next.length && cur[start] === next[start]) start++;
		let endCur = cur.length;
		let endNext = next.length;
		while (endCur > start && endNext > start && cur[endCur - 1] === next[endNext - 1]) {
			endCur--;
			endNext--;
		}
		view.dispatch({ changes: { from: start, to: endCur, insert: next.slice(start, endNext) } });
	});
	// ノードをクリックしたら、そのノードの書かれている行へ飛んで光らせる
	$effect(() => {
		const r = reveal;
		if (!r || !view) return;
		const doc = view.state.doc;
		const from = Math.min(r.from, doc.length);
		const to = Math.max(from, Math.min(r.to, doc.length) - 1);
		const first = doc.lineAt(from).number;
		const last = doc.lineAt(to).number;
		const ranges: Range<Decoration>[] = [];
		for (let n = first; n <= last; n++) ranges.push(flashLine.range(doc.line(n).from));
		// 同じ範囲を続けて選んでもアニメーションをやり直すため、一度消してから付ける
		view.dispatch({ effects: setFlash.of(Decoration.none) });
		view.dispatch({
			selection: { anchor: from },
			effects: [
				setFlash.of(Decoration.set(ranges)),
				EditorView.scrollIntoView(from, { y: 'start', yMargin: 28 })
			]
		});
	});
</script>

<div class="editor" bind:this={host}></div>

<style>
	.editor {
		height: 100%;
		min-height: 0;
	}
	@keyframes -global-dg-reveal {
		0%,
		40% {
			background: var(--flash);
		}
		100% {
			background: transparent;
		}
	}
</style>
