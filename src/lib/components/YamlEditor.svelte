<script lang="ts">
	import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
	import { yaml } from '@codemirror/lang-yaml';
	import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
	import { EditorState } from '@codemirror/state';
	import {
		EditorView,
		drawSelection,
		highlightActiveLine,
		highlightActiveLineGutter,
		keymap,
		lineNumbers
	} from '@codemirror/view';
	import { tags as t } from '@lezer/highlight';
	import { onMount } from 'svelte';

	let { value = $bindable() }: { value: string } = $props();

	let host: HTMLDivElement;
	let view: EditorView | undefined;

	// 明るい配色。キー・文字列・数値・コメントがひと目で区別できる程度に控えめに
	const highlight = HighlightStyle.define([
		{ tag: [t.propertyName, t.definition(t.propertyName)], color: '#1d4ed8' },
		{ tag: [t.string, t.special(t.string), t.content], color: '#0f766e' },
		{ tag: [t.number, t.bool, t.null], color: '#b45309' },
		{ tag: t.keyword, color: '#7c3aed' },
		{ tag: t.comment, color: '#94a3b8', fontStyle: 'italic' },
		{ tag: [t.punctuation, t.separator, t.squareBracket, t.brace], color: '#94a3b8' },
		{ tag: [t.labelName, t.meta, t.typeName], color: '#7c3aed' }
	]);

	const theme = EditorView.theme({
		'&': { height: '100%', fontSize: '12.5px', backgroundColor: 'var(--surface)' },
		'&.cm-focused': { outline: 'none' },
		'.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.65' },
		'.cm-content': { padding: '8px 0', caretColor: 'var(--accent)' },
		'.cm-gutters': {
			backgroundColor: 'var(--surface)',
			color: '#c0c6d0',
			border: 'none',
			paddingLeft: '6px'
		},
		'.cm-activeLine': { backgroundColor: 'var(--accent-softer)' },
		'.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--muted)' },
		'&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
			backgroundColor: '#dbe6fe !important'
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
					syntaxHighlighting(highlight),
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
</script>

<div class="editor" bind:this={host}></div>

<style>
	.editor {
		height: 100%;
		min-height: 0;
	}
</style>
