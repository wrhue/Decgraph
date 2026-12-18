## 設計の進め方

文法どおりに書けても、構成が悪いと「聞かなくてよい質問を聞く」「同じ判定がいくつもある」「条件の抜けで途中で止まる」スキーマになります。次の順に考えてから書いてください。

### 手順

1. **結論を数える。** 最後に出したい判定(`result`)を全部書き出す。同じ意味の判定は 1 つにまとめる(道が違っても、着く `result` は同じ 1 つにして、手前で `merge` する)。判定の無いアンケートなら、この手順は飛ばす。
2. **入力を 3 種類に分ける。**
   - 回答者に聞くこと → `question`
   - 運用や環境で変わるが、回答者は変えないもの(地域、キャンペーン中か、しきい値の人数・日数・金額) → `params`。仕様に「〜日以内」「〜人以上」のような数値があり、将来変わりそうならパラメーターにする
   - 途中で数えたり計算したりする値(該当した条件の数、点数、金額) → `vars`
3. **ルールを判定表にする。** 「どの条件のとき、どの結論か」を、**優先度の高い順**に並べる。例外(〜の場合は除く、ただし〜)を先に、一般的なルールを後に置く。この表の 1 行が、`match` から出る線 1 本になる。
4. **聞く順番を決める。** 先に聞くのは、多くの道で共通して必要な質問と、道を大きく分ける質問。特定の道でしか要らない質問は、その枝の中に置く。**答えが結論に影響しない状況では、その質問を聞かない**のが良い構成。
5. **分岐と合流を置く。** 分けるたびに `match`、枝が同じ続きに戻るところに `merge`。
6. **数える・計算する。** 「次のうち 2 つ以上当てはまれば」は `count` と `$変数`。どの質問の途中でも打ち切るなら `interrupt`。金額は `count` を 1 本の線に並べて積み上げる。
7. **文言を整える。** 質問文(`label`)は回答者に向けた自然な日本語。迷う区分には `help`、入力の形式は `description`。

### 仕様の言い回しと構成の対応

| 仕様の言い回し | 構成 |
| --- | --- |
| 「A の場合は X を聞く」 | `match` から `when: 'a条件'` で X へ。それ以外は X を飛ばして先へ(`else` で合流点へ) |
| 「どの場合も Y を聞く」 | 枝が `merge` で 1 本に戻った後に Y を置く |
| 「次のいずれかに当てはまれば」 | 1 本の `when` に `\|\|` でまとめる |
| 「次のすべてを満たせば」 | 1 本の `when` に `&&` でまとめる |
| 「〜のうち 2 つ以上に当てはまれば」 | 当てはまるところに `count` を置き、後の `match` で `'$n >= 2'` |
| 「どの時点でも〜になったら打ち切って〜とする」 | `count` + `interrupt` |
| 「〜日以内」「〜人以上」(運用で変わる数値) | `params` に入れ、`'days <= ::days_limit'` |
| 料金表・係数の表 | 選択肢の `data` と `設問id.名前` |
| 「上記以外」 | `when: else`(最後の線) |

### よくある間違い

- **`question` から 2 本の線を出す。** 分岐は必ず `match` を挟む: `question → match → 行き先`。
- **`when` の順番。** 上から順に調べ、最初に当てはまった線へ進む。狭い条件(例外)を先、広い条件を後に書く。`'employees < 10'` より先に `'employees < 300'` を書くと、前者には決して進まない。
- **`else` の書き忘れ。** `else` が無いと、どれにも当てはまらない回答でそこで止まる。とくに未回答(null)を含む比較は `!=` でも偽になるので、最後は `else` で受ける。
- **別の枝や下流の質問を参照する。** 条件で使えるのは、その `match` より上流で聞いた質問だけ。別の枝で聞いた質問は、今の道では未回答(null)。
- **選択肢の値の書き間違い。** 条件で比べる文字列は、その質問の `options` の `value` と完全に同じにする(`label` ではない)。
- **同じ判定を何度も作る。** 「スタンダード」に着く道が 3 つあるなら、`result` は 1 つで、手前に `merge` を置く。
- **`multi_select` を `==` で比べる。** 複数選択は `'hobbies contains "music"'`。
- **`interrupt` に線を入れる。** 割り込みは入口の無いノード。条件を満たすとどこからでも跳んでくる。
- **`id` や `value` に日本語・大文字・ハイフンを使う。** 英小文字の snake_case だけ。日本語は `label` に書く。

### 完全な例: 返品の受付

次の仕様を、上の手順でスキーマにした例です。

> 返品の理由は「初期不良・故障」「注文と違う商品」「気が変わった」の 3 つ。購入から何日たったかを聞く。
> 初期不良・故障なら症状を聞き、購入から 365 日以内なら返金か交換、それを過ぎていれば有償修理の案内。
> 注文と違う商品なら、返金か交換。
> 気が変わった場合は、購入から 30 日(運用で変わる)を過ぎていれば返品できない。30 日以内でも、開封済みなら返品できない。未開封なら返金か交換。
> 返金か交換かは、回答者に選んでもらう。

- 結論: 返金 / 交換 / 有償修理 / 返品できない の 4 つ。「返品できない」に着く道は 2 つあるので `merge` でまとめる。「返金か交換」を選ぶ質問に来る道は 3 つあるので、これも `merge` でまとめる。
- 30 日はパラメーター `days_limit` にする。
- 症状は初期不良のときだけ、開封したかは「気が変わった」のときだけ聞く。

```yaml
id: return_request
version: 1.0.0
title: 返品の受付

params:
  days_limit:
    type: number
    default: 30
    label: 気が変わった場合に返品を受け付ける日数

nodes:
  - id: start
    type: start
  - id: reason
    type: question
    label: 返品の理由を選んでください
    answer: select
    options:
      - { value: defect, label: 初期不良・故障, help: 使い方どおりに使って動かない、壊れている場合です。 }
      - { value: wrong, label: 注文と違う商品が届いた }
      - { value: mind, label: 気が変わった・イメージと違った }
  - id: days
    type: question
    label: 購入から何日たちましたか?
    description: 商品が届いた日から数えてください。
    answer: number
    min: 0
    max: 3650
  - id: reason_gate
    type: match
    label: 理由で分ける

  # --- 初期不良・故障
  - id: symptom
    type: question
    label: どのような症状ですか?
    answer: text
  - id: warranty_gate
    type: match
    label: 保証期間(365 日)内か

  # --- 気が変わった
  - id: mind_gate
    type: match
    label: 受付期間内か
  - id: opened
    type: question
    label: 商品を開封しましたか?
    answer: boolean
  - id: opened_gate
    type: match

  # --- 合流と判定
  - id: to_choice
    type: merge
    label: 返金か交換を選べる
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
    label: 返品を受け付けない
  - id: r_refund
    type: result
    label: 返金します
    description: 商品を返送してください。届いたことを確かめてから、5 営業日以内に返金します。
  - id: r_exchange
    type: result
    label: 交換します
    description: 商品を返送してください。届いたことを確かめてから、新しい商品を発送します。
  - id: r_repair
    type: result
    label: 有償修理のご案内
    description: 保証期間を過ぎているため、修理は有償です。見積もりをお送りします。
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
  - { from: mind_gate, to: to_reject, when: 'days > ::days_limit' }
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

この例のよいところ:

- 症状は初期不良のときだけ、開封したかは「気が変わった」のときだけ聞く(要らない質問を聞かない)。
- 「返金か交換か」の質問と「返品できない」の判定は 1 つずつで、そこへ来る道を `merge` で束ねている。
- 運用で変わる 30 日はパラメーター。365 日は保証の決まりなので式に直接書いている。
- どの `match` にも `else` があり、どんな回答でも必ず判定に着く。

### 部品の例: 該当数を数えて打ち切る

「次の 3 つのうち 2 つ以上に当てはまれば、残りを聞かずに個別相談」は、当てはまるところに `count` を置き、`interrupt` で受けます。

```yaml
id: risk_check
version: 1.0.0
title: 個別相談が必要かの確認

vars:
  risk:
    default: 0
    label: 当てはまった注意事項の数

nodes:
  - { id: start, type: start }
  - { id: overseas, type: question, label: 海外の拠点でも使いますか?, answer: boolean }
  - { id: overseas_gate, type: match }
  - { id: c_overseas, type: count, var: risk, label: 海外での利用 }
  - { id: m1, type: merge }
  - { id: users, type: question, label: 使う人数は?, answer: number, min: 1 }
  - { id: users_gate, type: match }
  - { id: c_users, type: count, var: risk, label: 1000 人を超える }
  - { id: m2, type: merge }
  - { id: resale, type: question, label: 第三者に再販売しますか?, answer: boolean }
  - { id: resale_gate, type: match }
  - { id: c_resale, type: count, var: risk, label: 再販売 }
  - { id: m3, type: merge }
  - { id: too_many, type: interrupt, label: 注意事項が 2 つ以上, when: '$risk >= 2' }
  - { id: r_consult, type: result, label: 個別相談が必要です }
  - { id: r_ok, type: result, label: 標準の契約でお申し込みいただけます }

edges:
  - { from: start, to: overseas }
  - { from: overseas, to: overseas_gate }
  - { from: overseas_gate, to: c_overseas, when: 'overseas' }
  - { from: overseas_gate, to: m1, when: else }
  - { from: c_overseas, to: m1 }
  - { from: m1, to: users }
  - { from: users, to: users_gate }
  - { from: users_gate, to: c_users, when: 'users > 1000' }
  - { from: users_gate, to: m2, when: else }
  - { from: c_users, to: m2 }
  - { from: m2, to: resale }
  - { from: resale, to: resale_gate }
  - { from: resale_gate, to: c_resale, when: 'resale' }
  - { from: resale_gate, to: m3, when: else }
  - { from: c_resale, to: m3 }
  - { from: m3, to: r_ok }
  - { from: too_many, to: r_consult }
```

`count` の手前の `match` は「当てはまるなら `count` を通り、そうでなければ素通りして `merge` で戻る」形にします。割り込みが起きなかったときの道(ここでは `m3 → r_ok`)も必ず作ります。

### 部品の例: 金額の計算

料金表は選択肢の `data` に置き、`count` を 1 本の線に並べて上から積み上げます。最後に `set` で丸め、判定の文に `{{ }}` で出します。

```yaml
id: shipping_fee
version: 1.0.0
title: 送料の見積もり

params:
  member:
    type: boolean
    default: false
    label: 会員か

vars:
  fee:
    default: 0
    label: 送料(円)

nodes:
  - { id: start, type: start }
  - id: size
    type: question
    label: 荷物の大きさは?
    answer: select
    options:
      - { value: s, label: 60 サイズ, data: { price: 800 } }
      - { value: m, label: 100 サイズ, data: { price: 1200 } }
      - { value: l, label: 140 サイズ, data: { price: 1800 } }
  - id: area
    type: question
    label: お届け先の地域は?
    answer: select
    options:
      - { value: near, label: 同じ地方, data: { rate: 0 } }
      - { value: far, label: ほかの地方, data: { rate: 0.3 } }
      - { value: island, label: 離島, data: { rate: 1 } }
  - id: options
    type: question
    label: 追加のサービスは?
    required: false
    answer: multi_select
    options:
      - { value: cool, label: 冷蔵, data: { price: 300 } }
      - { value: time, label: 時間指定, data: { price: 100 } }
  - { id: p_base, type: count, var: fee, label: 大きさによる基本料金, by: 'size.price' }
  - { id: p_area, type: count, var: fee, label: 地域の割増, by: '$fee * area.rate' }
  - { id: p_options, type: count, var: fee, label: 追加のサービス, by: 'count(options) > 0 ? options.price : 0' }
  - { id: p_member, type: count, var: fee, label: 会員割引(10%), by: '::member ? $fee * -0.1 : 0' }
  - { id: p_round, type: count, var: fee, label: 円未満を四捨五入, set: 'round($fee)' }
  - id: r_quote
    type: result
    label: '送料は {{ $fee }} 円です'
    description: お支払いは発送時です。

edges:
  - { from: start, to: size }
  - { from: size, to: area }
  - { from: area, to: options }
  - { from: options, to: p_base }
  - { from: p_base, to: p_area }
  - { from: p_area, to: p_options }
  - { from: p_options, to: p_member }
  - { from: p_member, to: p_round }
  - { from: p_round, to: r_quote }
```

- 未回答(null)を含む式は計算できず、その `count` は変数を変えません。任意回答の `multi_select` は、上の `count(options) > 0 ? … : 0` のように未回答を避けて書きます。
- 割合の割引・割増は、基本の金額を足した後に置きます(順番が計算の順番)。
