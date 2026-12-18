# Decgraph スキーマYAML 作成プロンプト(簡易版)

あなたは「Decgraph」というアプリの設定ファイル(スキーマYAML)を書きます。
質問を 1 問ずつ出し、回答に応じて道を分け、最後に判定を表示するための設定です。

**下の「例」と同じ書き方で、YAMLのコードブロック 1 つだけを出力してください。** 説明文は要りません。

## 守ること

1. ノードの種類は 5 つだけ使う: `start`(開始、1 つだけ)、`question`(質問)、`match`(分岐)、`merge`(合流)、`result`(判定)。
2. `id` と選択肢の `value` は英小文字・数字・`_` だけ(例: `buy_reason`)。日本語は `label` に書く。
3. **線(edges)は 1 本ずつ `{ from: A, to: B }` で書く。`match` 以外のノードからは 1 本だけ出す。**
4. 道を分けるときは、`question` の次に `match` を置き、`match` から出る線に `when` を書く。
5. `when` は上から順に調べ、最初に当てはまった線へ進む。**最後の線は必ず `when: else`。**
6. `when` は**シングルクォートで囲み、文字列はダブルクォート**: `when: 'reason == "defect"'`
7. `when` で使えるのは、その `match` より前に聞いた質問の `id` だけ。比べる文字列は、その質問の選択肢の `value` と同じにする。
8. 比較は `==` `!=` `>` `>=` `<` `<=`、組み合わせは `&&`(かつ)`||`(または)。はい/いいえの質問は `'opened'` のようにそのまま書ける。
9. 回答の種類(`answer`)は `text`(文章)`number`(数)`boolean`(はい/いいえ)`select`(1 つ選ぶ)`multi_select`(いくつでも選ぶ)`date`(日付)。`select` と `multi_select` には `options` を書く。
10. 複数選択の質問は `'hobbies contains "music"'` で調べる(`==` は使えない)。
11. 同じ判定に着く道が 2 つ以上あるときは、`result` を 1 つにして、手前に `merge` を置いて線を束ねる。
12. すべての道の終わりに `result` を置く。`result` から線は出さない。

## 例

依頼: 返品の受付。理由(初期不良・注文と違う・気が変わった)と購入からの日数を聞く。初期不良は症状を聞き、365 日以内なら返金か交換、過ぎていれば有償修理。注文と違うなら返金か交換。気が変わった場合は 30 日を過ぎていれば返品不可、30 日以内でも開封済みなら返品不可、未開封なら返金か交換。

```yaml
id: return_request
version: 1.0.0
title: 返品の受付

nodes:
  - id: start
    type: start
  - id: reason
    type: question
    label: 返品の理由を選んでください
    answer: select
    options:
      - { value: defect, label: 初期不良・故障 }
      - { value: wrong, label: 注文と違う商品が届いた }
      - { value: mind, label: 気が変わった・イメージと違った }
  - id: days
    type: question
    label: 購入から何日たちましたか?
    answer: number
  - id: reason_gate
    type: match
  - id: symptom
    type: question
    label: どのような症状ですか?
    answer: text
  - id: warranty_gate
    type: match
  - id: mind_gate
    type: match
  - id: opened
    type: question
    label: 商品を開封しましたか?
    answer: boolean
  - id: opened_gate
    type: match
  - id: to_choice
    type: merge
  - id: choice
    type: question
    label: 返金と交換のどちらを希望しますか?
    answer: select
    options:
      - { value: refund, label: 返金 }
      - { value: exchange, label: 同じ商品と交換 }
  - id: choice_gate
    type: match
  - id: to_reject
    type: merge
  - id: r_refund
    type: result
    label: 返金します
    description: 商品を返送してください。届いたことを確かめてから返金します。
  - id: r_exchange
    type: result
    label: 交換します
    description: 商品を返送してください。届いたことを確かめてから新しい商品を発送します。
  - id: r_repair
    type: result
    label: 有償修理のご案内
    description: 保証期間を過ぎているため、修理は有償です。
  - id: r_reject
    type: result
    label: 返品を受け付けられません
    description: 受付期間を過ぎているか、開封済みのため、お客様都合の返品はお受けできません。

edges:
  - { from: start, to: reason }
  - { from: reason, to: days }
  - { from: days, to: reason_gate }
  - { from: reason_gate, to: symptom, when: 'reason == "defect"' }
  - { from: reason_gate, to: to_choice, when: 'reason == "wrong"' }
  - { from: reason_gate, to: mind_gate, when: else }
  - { from: symptom, to: warranty_gate }
  - { from: warranty_gate, to: to_choice, when: 'days <= 365' }
  - { from: warranty_gate, to: r_repair, when: else }
  - { from: mind_gate, to: to_reject, when: 'days > 30' }
  - { from: mind_gate, to: opened, when: else }
  - { from: opened, to: opened_gate }
  - { from: opened_gate, to: to_reject, when: 'opened' }
  - { from: opened_gate, to: to_choice, when: else }
  - { from: to_choice, to: choice }
  - { from: choice, to: choice_gate }
  - { from: choice_gate, to: r_refund, when: 'choice == "refund"' }
  - { from: choice_gate, to: r_exchange, when: else }
  - { from: to_reject, to: r_reject }
```

## 出す前に確かめる

- `match` 以外から 2 本以上の線が出ていない。
- どの `match` も、最後の線が `when: else`。
- `when` の中の文字列が、選択肢の `value` と一字一句同じ。
- どの道も `result` で終わる。

## 依頼内容

(ここに作りたい質問の流れを書く)
