# Decgraph

質問リストを DAG(有向非巡回グラフ)として定義し、上から下へ「再生」して回答を集めるアプリ。
SvelteKit + TypeScript の SPA で、バックエンドはありません。

## 使い方

```sh
npm install
npm run dev
```

1. **スキーマを用意する。** 右上の「AI用プロンプトをコピー」で仕様プロンプトをコピーし、ChatGPT などにスキーマYAMLを書かせる。
2. **読み込む。** 「開く」でYAMLファイルを開くか、左下の「スキーマYAML」欄に貼り付ける。左上にグラフが表示される。
3. **再生する。** 右ペインで「開始」を押し、1問ずつ回答する。通った経路がグラフ上で強調される。
4. **回答を保存する。** 回答ペーンの下に回答YAMLが常に表示され、回答するたびに1行ずつ育っていく(増えた行は一瞬黄色く光る)。いつでも保存・コピーできる。

### エディタでできること

- ノードをドラッグすると、位置が `pos: [x, y]` としてYAMLに書き戻される。`pos` が無いノードは自動で上から下に並ぶ。
- 分岐(`match`)ノードは六角形で、分岐の数だけ下に出力ソケットが並ぶ(`1`, `2`, …, `else`)。クリックすると分岐の一覧が開き、条件式を直接書くか「かんたん設定」で変数・値・比較を選んで設定できる。
- 線にマウスを乗せると、その線と条件ラベル、両端のノードが強調される。
- 合流(`merge`)ノードは紫のカプセル型で、入ってくる線ごとに上辺にソケットが並ぶ。たくさんの線を1か所に集めるときに使う。ソケットは線の出どころの左右の位置順に自動で並ぶ。
- 左の「グラフ」パネルで、タイトル・グラフ名・バージョン・厳密チェックと、パラメーター(追加・名前・表示名・型・既定値・削除)を編集できる。パラメーターやグラフ名を変えると、条件式の中の参照も書き換わる。
- スキーマYAMLはシンタックスハイライト付きのエディタで直接編集できる。
- 「保存」(Ctrl+S)は開いたファイルを直接上書きする(Chromium系のみ。他のブラウザではダウンロードになる)。
- グラフパラメーターは開始フォームで変更でき、URLクエリ(`?region=US`)でも初期値を上書きできる。

## スキーマと回答の形式

スキーマYAMLの仕様は [src/lib/ai-prompt.md](src/lib/ai-prompt.md) にまとめてあります(AIに渡すプロンプトと同じもの)。
テンプレートは [src/lib/templates/](src/lib/templates/) にあり、ヘッダーの「テンプレート」から開けます。

- [license.yaml](src/lib/templates/license.yaml): 架空ソフトのライセンス判定(起動時に開く)。法人の人数、NPO の種類、教育機関の用途などで複雑に分岐し、合流ノードで束ねて 6 種類の判定に行き着く
- [survey.yaml](src/lib/templates/survey.yaml): 年齢や趣味で分岐する小さなアンケート

判定(`result`)ノードにたどり着くと、回答画面に判定結果が表示され、回答YAMLの `_meta.result` にその id が入ります。

「ある条件を n 個以上満たしたら強制的に某と判定する」には、変数(`vars`)・加算(`count`)・割り込み(`interrupt`)を使います。加算ノードを通るたびに変数が増え、割り込みの条件(例: `$special >= 2`)を満たした時点で残りの質問を省いて割り込みノードへ跳びます。割り込みノードは入力ソケットのないローズ色のノードで、図の上でその先の流れが見えます。回答YAMLには `_meta.vars` と `_meta.interrupted_by` が入ります。ライセンス判定テンプレートでは、海外・グループ会社・共同研究・大規模 NPO・独立行政法人のうち 2 つを満たすと即「個別契約」になります(例: 販売地域 US で、従業員 300 人・グループ会社あり)。

回答YAMLは、設問の `id` をキーにしたフラットな形に `_meta` が付きます。通らなかった経路の設問は含まれません。

```yaml
_meta:
  schema: sample
  version: 1.2.0
  params:
    region: JP
  answered_at: 2026-12-17T15:10:34.668Z
age: 34
hobbies:
  - music
```

## 開発

| コマンド | 内容 |
| --- | --- |
| `npm run dev` | 開発サーバー |
| `npm test` | コアロジックのユニットテスト(Vitest) |
| `npm run check` | 型チェック |
| `npm run build` | 静的サイトを `build/` に出力 |
| `npm run build:single` | JS・CSS・アイコンをすべて埋め込んだ単体HTMLを `dist-single/decgraph.html` に出力。ファイルをダブルクリックで開くだけで動く |
| `npm run deploy` | ビルドして Cloudflare Workers(静的アセット)にデプロイ。設定は `wrangler.jsonc` |

公開先: https://decgraph.wrhue.workers.dev

デプロイ直後は、新しいファイルが全拠点に行き渡るまで数十秒ほど白い画面になることがある([docs/reports/2026-12-18-deploy-blank-page.md](docs/reports/2026-12-18-deploy-blank-page.md))。

コアロジックは `src/lib/core/` にあり、UIに依存しません。

| ファイル | 役割 |
| --- | --- |
| `expr.ts` | 条件式のパースと評価 |
| `schema.ts` | スキーマYAMLの読み込みと検証 |
| `play.ts` | 再生時の遷移計算、回答YAMLの生成 |
| `layout.ts` | 自動レイアウト |
| `yaml-edit.ts` | GUI操作のYAMLへの書き戻し |

要件の経緯は [docs/hearing-sheets/mvp-dag-questionnaire.md](docs/hearing-sheets/mvp-dag-questionnaire.md) を参照。
