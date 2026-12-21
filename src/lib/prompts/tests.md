## テストケースYAML

スキーマとは別のファイルに、回答と期待する結果の組を並べます。Decgraph のテストモードで読み込むと、全件を実行して、食い違いを表示します。

```yaml
schema: return_request          # 対象のスキーマの id
tests:
  - name: 初期不良・10 日・返金
    answers: { reason: defect, days: 10, symptom: 電源が入らない, choice: refund }
    expect:
      result: r_refund
      asked: [reason, days, symptom, choice]
  - name: 初期不良・保証期間を過ぎた
    answers: { reason: defect, days: 400, symptom: 画面が割れた }
    expect:
      result: r_repair
      not_asked: [choice]
  - name: 気が変わった・ちょうど 30 日・未開封・交換
    answers: { reason: mind, days: 30, opened: false, choice: exchange }
    expect:
      result: r_exchange
  - name: 気が変わった・31 日
    answers: { reason: mind, days: 31 }
    expect:
      result: r_reject
      not_asked: [opened]
  - name: 気が変わった・受付日数を 60 日に変えた
    params: { days_limit: 60 }
    answers: { reason: mind, days: 31, opened: true }
    expect:
      result: r_reject
      asked: [reason, days, opened]
```

| 項目 | 内容 |
| --- | --- |
| `name` | テストの名前。条件が読み取れる名前にする |
| `params` | 省略可。既定値から変えるパラメーター |
| `today` | 省略可。式の `today()` が返す日付(`YYYY-MM-DD`) |
| `answers` | 設問の `id`: 回答。その道で聞かれる設問には、すべて回答を書く(必須の設問の回答が無いと失敗)。聞かれない設問は書かない |
| `expect.result` | たどり着く `result` の `id`(判定なしで終わるなら `null`) |
| `expect.interrupted_by` | 起きる割り込みの `id`(起きないなら `null`) |
| `expect.vars` | 変数の値(期待に書いた桁まで四捨五入して比べる)。例: `{ fee: 1404 }` |
| `expect.asked` | 聞かれる設問を、聞かれる順にすべて |
| `expect.not_asked` | 聞かれない設問 |
| `expect.text` | 判定の文(`label` と `description`)に含まれる文字 |

`expect` には書いた項目だけを確かめます。回答の値が選択肢に無い、`min` / `max` / `pattern` に合わない、といった誤りは `expect` に書かなくても失敗になります。

### テストの選び方

- **すべての `result` に、少なくとも 1 件。**
- **すべての `match` の、すべての線(`else` を含む)を、少なくとも 1 件が通る。**
- **しきい値はちょうどの値とその隣で。** `'days <= 30'` なら 30 と 31。パラメーターで変わるしきい値は、`params` で変えた件も 1 件。
- **割り込みは、起きる件と、1 つ足りずに起きない件。**
- **計算は、仕様書にある計算例をそのまま。** 期待値は自分で計算し直して確かめる。
- 仕様書に受け入れテストや例があれば、それを全部テストにする。
