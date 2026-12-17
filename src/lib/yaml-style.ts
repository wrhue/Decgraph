// スキーマYAMLエディタと回答YAMLビューで共通の、ハイライト(色は app.css の --hl-* で、ダークモードでも切り替わる)
import { HighlightStyle } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

export const yamlHighlight = HighlightStyle.define([
	{ tag: [t.propertyName, t.definition(t.propertyName)], color: 'var(--hl-key)' },
	{ tag: [t.string, t.special(t.string), t.content], color: 'var(--hl-string)' },
	{ tag: [t.number, t.bool, t.null], color: 'var(--hl-number)' },
	{ tag: t.keyword, color: 'var(--hl-keyword)' },
	{ tag: t.comment, color: 'var(--hl-comment)', fontStyle: 'italic' },
	{ tag: [t.punctuation, t.separator, t.squareBracket, t.brace], color: 'var(--hl-comment)' },
	{ tag: [t.labelName, t.meta, t.typeName], color: 'var(--hl-keyword)' }
]);
