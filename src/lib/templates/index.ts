import license from './license.yaml?raw';
import survey from './survey.yaml?raw';

export interface Template {
	id: string;
	name: string;
	description: string;
	yaml: string;
}

/** 先頭が起動時に開くスキーマ */
export const TEMPLATES: Template[] = [
	{
		id: 'license',
		name: 'ライセンス判定',
		description: '法人の規模や NPO・教育機関などで複雑に分岐し、合流ノードで束ねて 6 種類の判定に行き着く',
		yaml: license
	},
	{
		id: 'survey',
		name: 'シンプルなアンケート',
		description: '年齢や趣味で分岐する、11 ノードの小さな例',
		yaml: survey
	}
];
