import license from './license.yaml?raw';
import survey from './survey.yaml?raw';
import carInsurance from './car_insurance.yaml?raw';
import expo from './expo.yaml?raw';
import konbini from './konbini.yaml?raw';
import licenseTests from './license.tests.yaml?raw';
import surveyTests from './survey.tests.yaml?raw';
import carInsuranceTests from './car_insurance.tests.yaml?raw';
import expoTests from './expo.tests.yaml?raw';
import konbiniTests from './konbini.tests.yaml?raw';

export interface Template {
	id: string;
	name: string;
	description: string;
	yaml: string;
	/** テストケースYAML(テストモードで使う) */
	tests: string;
}

/** 先頭が起動時に開くスキーマ */
export const TEMPLATES: Template[] = [
	{
		id: 'license',
		name: 'ライセンス判定',
		description: '法人の規模や NPO・教育機関などで複雑に分岐し、合流ノードで束ねて 6 種類の判定に行き着く',
		yaml: license,
		tests: licenseTests
	},
	{
		id: 'car_insurance',
		name: '自動車保険の申込書',
		description: '項目は多く分岐は 2 か所だけ。最後に加算ノードで架空の保険料を計算して見積もりを出す',
		yaml: carInsurance,
		tests: carInsuranceTests
	},
	{
		id: 'expo',
		name: '展示会アンケート',
		description: '参加者・出展者・メディアの立場で 3 つに分かれ、立場ごとの質問のあと合流して共通の質問へ。勧める可能性で 3 つに分類する',
		yaml: expo,
		tests: expoTests
	},
	{
		id: 'konbini',
		name: 'コンビニ有人レジの会計',
		description: '研修用の早見表を図にした例。危険の確認、酒・たばこ(20 歳)と成人向け雑誌(18 歳)の年齢確認、税率、支払いの結果で 8 通りの終わり方に分かれる',
		yaml: konbini,
		tests: konbiniTests
	},
	{
		id: 'survey',
		name: 'シンプルなアンケート',
		description: '年齢や趣味で分岐する、11 ノードの小さな例',
		yaml: survey,
		tests: surveyTests
	}
];
