// スキーマYAMLエディタと回答YAMLビューで共通の、明るい配色のハイライト
import { HighlightStyle } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

export const yamlHighlight = HighlightStyle.define([
	{ tag: [t.propertyName, t.definition(t.propertyName)], color: '#1d4ed8' },
	{ tag: [t.string, t.special(t.string), t.content], color: '#0f766e' },
	{ tag: [t.number, t.bool, t.null], color: '#b45309' },
	{ tag: t.keyword, color: '#7c3aed' },
	{ tag: t.comment, color: '#94a3b8', fontStyle: 'italic' },
	{ tag: [t.punctuation, t.separator, t.squareBracket, t.brace], color: '#94a3b8' },
	{ tag: [t.labelName, t.meta, t.typeName], color: '#7c3aed' }
]);
