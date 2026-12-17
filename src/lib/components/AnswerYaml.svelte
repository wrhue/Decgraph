<!-- 回答YAMLの読み取り専用ビュー。回答が増えるたびに、増えた行を一瞬光らせて見えるところまでスクロールする -->
<script lang="ts">
	import { yaml } from '@codemirror/lang-yaml';
	import { syntaxHighlighting } from '@codemirror/language';
	import { EditorState, StateEffect, StateField, type Range } from '@codemirror/state';
	import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
	import { yamlHighlight } from '#lib/yaml-style.ts';
	import { onMount } from 'svelte';

	let { value }: { value: string } = $props();

	let host: HTMLDivElement;
	let view: EditorView | undefined;

	const setGrown = StateEffect.define<DecorationSet>();
	const grown = StateField.define<DecorationSet>({
		create: () => Decoration.none,
		update(deco, tr) {
			for (const e of tr.effects) if (e.is(setGrown)) return e.value;
			return deco.map(tr.changes);
		},
		provide: (f) => EditorView.decorations.from(f)
	});
	const grownLine = Decoration.line({ class: 'cm-grown' });

	const theme = EditorView.theme({
		'&': { height: '100%', fontSize: '12px', backgroundColor: 'transparent' },
		'&.cm-focused': { outline: 'none' },
		'.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.65' },
		'.cm-content': { padding: '10px 0' },
		'.cm-line': { padding: '0 14px' },
		'.cm-grown': { animation: 'dg-grow 1.6s ease-out' }
	});

	/** 前になかった行(answered_at は毎回変わるので除く) */
	function newLines(before: string, after: string): number[] {
		const old = new Map<string, number>();
		for (const l of before.split('\n')) old.set(l, (old.get(l) ?? 0) + 1);
		const out: number[] = [];
		after.split('\n').forEach((l, i) => {
			const n = old.get(l) ?? 0;
			if (n > 0) old.set(l, n - 1);
			else if (!/^\s*answered_at:/.test(l)) out.push(i + 1);
		});
		return out;
	}

	onMount(() => {
		view = new EditorView({
			parent: host,
			state: EditorState.create({
				doc: value,
				extensions: [
					EditorState.readOnly.of(true),
					EditorView.editable.of(false),
					yaml(),
					syntaxHighlighting(yamlHighlight),
					grown,
					theme,
					EditorView.contentAttributes.of({ 'aria-label': '回答YAML' })
				]
			})
		});
		return () => view?.destroy();
	});

	$effect(() => {
		const next = value;
		if (!view) return;
		const cur = view.state.doc.toString();
		if (next === cur) return;
		const lines = newLines(cur, next);
		view.dispatch({ changes: { from: 0, to: cur.length, insert: next } });
		const doc = view.state.doc;
		const ranges: Range<Decoration>[] = lines.map((n) => grownLine.range(doc.line(n).from));
		view.dispatch({
			effects: [
				setGrown.of(Decoration.set(ranges)),
				...(lines.length
					? [EditorView.scrollIntoView(doc.line(lines[lines.length - 1]).from, { y: 'nearest' })]
					: [])
			]
		});
	});
</script>

<div class="viewer" bind:this={host}></div>

<style>
	.viewer {
		height: 100%;
		min-height: 0;
	}
	@keyframes -global-dg-grow {
		0% {
			background: var(--flash);
		}
		100% {
			background: transparent;
		}
	}
</style>
