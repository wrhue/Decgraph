// AI用プロンプト。相手のAIの強さに合わせて 3 種類を用意する。
// 中身は共通の部品(文法・設計の進め方・テストケース・チェックリスト)を組み合わせて作る。
import agentHead from './agent-head.md?raw';
import chatHead from './chat-head.md?raw';
import checklist from './checklist.md?raw';
import design from './design.md?raw';
import lite from './lite.md?raw';
import reference from './reference.md?raw';
import tests from './tests.md?raw';

export interface AiPrompt {
	id: 'lite' | 'chat' | 'agent';
	name: string;
	/** どんなAI向けか(選ぶときに見せる) */
	target: string;
	note: string;
	text: string;
}

const join = (...parts: string[]) => parts.map((p) => p.trim()).join('\n\n') + '\n';

export const AI_PROMPTS: AiPrompt[] = [
	{
		id: 'lite',
		name: '簡易',
		target: '軽量なチャットボット(Haiku など)',
		note: '規則を 12 個と、完全な例を 1 つだけに絞った短い版です。小さな質問の流れ向け。分岐・合流・判定だけを使い、計算や割り込みは使いません。',
		text: lite
	},
	{
		id: 'chat',
		name: 'チャット',
		target: '高性能なチャット(ChatGPT・Claude など)',
		note: '文法に加えて、設計の手順・言い回しと構成の対応・よくある間違い・完全な例を含みます。続けて仕様書を貼ると、前提・スキーマ・テストケースを出します。',
		text: join(chatHead, reference, design, tests, checklist, '## 依頼内容\n\n(ここに作りたい質問の流れや、元になる仕様書を貼る)')
	},
	{
		id: 'agent',
		name: 'エージェント',
		target: 'コーディングエージェント(Claude Code・Opus など)',
		note: '大量の仕様書から、要件の表 → 矛盾の洗い出し → 設計 → スキーマ → テスト → 自己検証の順に進める手順書付きです。ファイルを読み書きできるエージェント向け。',
		text: join(
			agentHead,
			reference,
			design,
			tests,
			checklist,
			'## 資料\n\n(ここに資料の場所か本文を書く。例: `docs/spec/` 以下の仕様書をすべて読んでください)'
		)
	}
];
