// 画面に出す日本語の名前とアイコン
import BadgeCheck from '@lucide/svelte/icons/badge-check';
import CalendarDays from '@lucide/svelte/icons/calendar-days';
import CircleDot from '@lucide/svelte/icons/circle-dot';
import Flag from '@lucide/svelte/icons/flag';
import Hash from '@lucide/svelte/icons/hash';
import Merge from '@lucide/svelte/icons/merge';
import CirclePlus from '@lucide/svelte/icons/circle-plus';
import Zap from '@lucide/svelte/icons/zap';
import ListChecks from '@lucide/svelte/icons/list-checks';
import Split from '@lucide/svelte/icons/split';
import ToggleRight from '@lucide/svelte/icons/toggle-right';
import Type from '@lucide/svelte/icons/type';
import type { Component } from 'svelte';
import type { AnswerType, NodeDef, ParamType } from './core/types.ts';

export const ANSWER_LABEL: Record<AnswerType, string> = {
	text: 'テキスト',
	number: '数値',
	boolean: 'はい/いいえ',
	select: '選択',
	multi_select: '複数選択',
	date: '日付'
};

export const PARAM_LABEL: Record<ParamType, string> = {
	text: 'テキスト',
	number: '数値',
	boolean: 'はい/いいえ'
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Icon = Component<any>;

const ANSWER_ICON: Record<AnswerType, Icon> = {
	text: Type,
	number: Hash,
	boolean: ToggleRight,
	select: CircleDot,
	multi_select: ListChecks,
	date: CalendarDays
};

export function nodeKind(node: NodeDef): { label: string; icon: Icon } {
	if (node.type === 'start') return { label: '開始', icon: Flag };
	if (node.type === 'match') return { label: '分岐', icon: Split };
	if (node.type === 'merge') return { label: '合流', icon: Merge };
	if (node.type === 'count') return { label: '加算', icon: CirclePlus };
	if (node.type === 'interrupt') return { label: '割り込み', icon: Zap };
	if (node.type === 'result') return { label: '判定', icon: BadgeCheck };
	const a = node.answer ?? 'text';
	return { label: ANSWER_LABEL[a], icon: ANSWER_ICON[a] };
}
