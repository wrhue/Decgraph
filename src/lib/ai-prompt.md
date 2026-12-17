# Decgraph スキーマYAML 作成プロンプト

あなたは「Decgraph」というアプリのスキーマYAMLを書きます。
Decgraph は、質問リストを DAG(有向非巡回グラフ)として定義し、それを上から下へ「再生」して回答を集めるアプリです。
設問は線に沿って1問ずつ出題され、`match` ノードで回答やパラメーターに応じて分岐します。

以下の仕様を厳密に守り、**YAMLのコードブロック1つだけ**を出力してください。

**回答者の目に触れる文(`title`、`label`、`description`、`help`、選択肢の `label` と `help`、パラメーターの `label`)はすべて日本語で書いてください。**
`id`、選択肢の `value`、条件式は英小文字の snake_case のままにします。

## 全体の形

```yaml
id: sample              # グラフ名。英小文字で始まる snake_case(a-z, 0-9, _)
version: 1.2.0          # 英数字と「.」のみ。形式は自由(1.2.0 / sn2023.398 など)
title: サンプル          # 省略可
strict: false           # 省略可。true にすると「必ず通るノード」しか条件式で参照できない

params:                 # 省略可。グラフ自体のパラメーター
  region:
    type: text          # text / number / boolean
    default: JP
    label: 地域          # 省略可

nodes:
  - id: start
    type: start
  - id: age
    type: question
    label: 年齢を教えてください
    answer: number
  - id: age_gate
    type: match
  - id: hobby
    type: question
    label: 趣味は?
    answer: text
  - id: guardian
    type: question
    label: 保護者の名前は?
    answer: text

edges:
  - { from: start, to: age }
  - { from: age, to: age_gate }
  - { from: age_gate, to: hobby, when: 'age > 3' }
  - { from: age_gate, to: guardian, when: else }
```

## ノード

- すべてのノードは `id` と `type` を持つ。`id` は英小文字で始まる snake_case で、グラフ内で一意。人間が読んで意味のわかる名前にする。
- `true` `false` `else` `contains` `and` `or` `not` は `id` にもパラメーター名にも使えない。
- `type` は次の7種類。
  - `start`: 開始点。**必ず1つだけ**置く。入ってくる線は持てない。
  - `question`: 設問。回答は `id` をキーにして記録される(例: `age: 34`)。
  - `match`: 分岐。自分では何も質問せず、出ていく線の `when` で行き先を決める。
  - `merge`: 合流。何本でも線を受け取り、1本だけ線を出す。どれか1本から来たらそのまま先へ進む(質問はしない)。たくさんの線が1つのノードに集まるときは、手前に `merge` を置いて束ねる。`label` に「法人として扱う」のような意味を書くとわかりやすい。
  - `count`: 加算。通ると `var` の変数を `by`(省略時 1)だけ増やし、そのまま先へ進む。出す線は1本。`label` に数えている条件の名前を書く。`by` には式も書ける(例: `by: 'car_class.base'`、`by: '$premium * -0.1'`)。`by` の代わりに `set` と書くと、足すのではなく式の値を変数に入れる(例: `set: 'round($premium)'`)。`by` と `set` は同時に書けない。保険料などの計算は、加算ノードを1本の線に並べて上から順に積み上げる。料金表は選択肢の `data` に書く(下の「選択肢のデータ」)。
  - `interrupt`: 割り込み。`when` に条件を書く(`$変数` と `::パラメーター` だけ参照できる)。`count` で変数が増えるたびに YAML の順に調べ、最初に条件を満たした割り込みへ**その場で跳び**、残りの質問を省いてその下へ進む。割り込みは1回の回答で1度だけ。**入ってくる線は持てない**(どこからでも飛んでくる入口)。出す線は1本で、たいていは判定の手前の `merge` につなぐ。「ある条件を n 個以上満たしたら強制的に某と判定する」に使う。
  - `result`: 判定結果。たどり着いたら `label`(判定の名前)と `description`(説明)を表示して終了する。文中の `{{ 式 }}` は計算した値に置き換えて表示する(例: `label: '年額 {{ $premium }} 円'`。数値は四捨五入して 3 桁区切り)。出ていく線は持てない。判定・診断・おすすめなど「結論」があるスキーマでは、すべての道の終わりに置く。
- 出ていく線の無い `question` に着いても終了する(判定を出さないアンケートならこれでよい)。
- `pos: [x, y]` でエディタ上の位置を指定できるが、**書かなくてよい**(自動で上から下に並ぶ)。

### question の項目

| 項目 | 内容 |
| --- | --- |
| `label` | 質問文 |
| `answer` | `text` / `number` / `boolean` / `select` / `multi_select` / `date` |
| `options` | `select` と `multi_select` で必須。`[{ value: music, label: 音楽 }]` の形で、`label` は日本語にする。迷いそうな選択肢には `help` を付けられる(`{ value: personal, label: 個人, help: 個人事業主もこちらです。 }`) |
| `required` | 省略時 `true`。任意回答にするなら `false` |
| `min` / `max` | 省略可。入力できる範囲。`number` では数値、`date` では `YYYY-MM-DD` |
| `pattern` | 省略可。`text` の形式を正規表現で書く(回答の全体が一致すること。例: `pattern: '\d{7}'`) |
| `description` | 省略可。質問の下に常に出す短い補足 |
| `help` | 省略可。質問文の横の「?」にマウスを乗せると出る解説。区分の選び方・数え方・単位など、回答者が迷いそうなところに書く |

### 変数と割り込みの例

```yaml
vars:                       # グラフの中だけで使う数。回答者は変えられない
  special:
    default: 0
    label: 特殊な条件の数
nodes:
  - { id: c_overseas, type: count, var: special, label: 海外 }
  - { id: special_case, type: interrupt, label: 特殊な条件が 2 つ以上, when: '$special >= 2' }
edges:
  - { from: special_case, to: to_custom }
```

### result の項目

| 項目 | 内容 |
| --- | --- |
| `label` | 必須。判定の名前(例: `Pro ライセンス`) |
| `description` | 省略可。判定の説明 |

たどり着いた判定の `id` は、回答YAMLの `_meta.result` に記録される。

回答の値は、`text` が文字列、`number` が数値、`boolean` が `true`/`false`、`select` が選んだ `value`、
`multi_select` が `value` の配列、`date` が `YYYY-MM-DD` の文字列。未回答は null。

## 線(edges)

- `{ from: 上流のid, to: 下流のid }`。閉路は作れない。
- **`match` 以外のノードから出せる線は1本だけ。** 分岐は必ず `match` で行う。
- 複数の線が1つのノードに合流してよい(どれか1本から来れば出題される)。
- `match` から出る線には必ず `when` を書く。
  - **YAMLに書いた順に上から評価し、最初に真になった1本へ進む。**
  - `when: else` は「それ以外すべて」。必ず最後に書く。
  - `else` が無く、どの条件にも当たらなければ、そこで終了する。
- `match` 以外から出る線に `when` は書けない。

## 条件式(when)

**必ずシングルクォートで囲み、式の中の文字列はダブルクォートで書く。** 例: `when: 'plan == "pro" && age >= 20'`

- 比較: `==` `!=` `>` `>=` `<` `<=`
- 含む: `contains`(`multi_select` の回答に値が含まれるか。例: `'hobbies contains "music"'`)
- 論理: `&&` `||` `!`、括弧 `( )`
- 値: 数値(`3`, `-1.5`)、文字列(`"JP"`)、`true`、`false`
- 四則演算 `+` `-` `*` `/` と、`条件 ? A : B` が使える(値の計算は主に加算の `by` と判定の `{{ }}` で使う)。数値でない値や未回答を含む計算は null、0 での割り算も null。
- 関数: `round(x)` `round(x, 桁)` `floor(x)` `ceil(x)` `abs(x)` `min(a, b, …)` `max(a, b, …)` `count(multi_select の設問)` `years_between(日付, 日付)`(満年数) `today()`。これ以外の関数と、`and` / `or` / `not` という単語は使えない。
- **比べる値は設問の種類に合わせる(合わないとエラー)。** `select` と比べる文字列は、その設問の `options` の `value` のどれかにする。`multi_select` は `contains` だけ(`==` は不可)、`select` に `contains` は不可。`number` の設問・`number` のパラメーター・`$変数` は数値と、`boolean` は `true` / `false` と比べる。
- `boolean` の設問は `'is_member'` や `'!is_member'` のようにそのまま条件にできる。
- `date` は `'start_date >= "2026-01-01"'` のように文字列として比較できる。

### 参照できるもの

- **設問の回答**: `id` をそのまま書く(`age`)。
  参照できるのは、その `match` の**上流にある `question` だけ**。下流や別の枝のノードは参照できない。
- **グラフパラメーター**: `::region` または `グラフid::region`(例: `sample::region`)と書く。

- **変数**: `$special` と書く(`vars` に定義したもの)。その時点までに加算された値になる。

### 選択肢のデータ

選択肢に `data` を書くと、式から `設問id.名前` で、選んだ選択肢の値を読める。料金表のような対応は「? :」を重ねず、これで書く。

```yaml
- id: car_class
  type: question
  label: 車の種類は?
  answer: select
  options:
    - { value: kei, label: 軽自動車, data: { base: 32000 } }
    - { value: sedan, label: セダン, data: { base: 45000 } }
- { id: p_base, type: count, var: premium, label: 基本保険料, by: 'car_class.base' }
```

式で使う名前は、その設問の**すべての選択肢**の `data` に書く。`multi_select` では、選んだ選択肢の値の合計になる。

### 未回答の扱い

- 上流にあっても今回の経路で通らなかった設問や、任意回答で空だった設問の値は null。
- null を含む比較は `!=` も含めてすべて偽になる。
- `strict: true` のときは、その `match` に来るまでに**必ず通る**設問しか参照できない(違反はエラー)。

## チェックリスト

出力前に次を確認してください。

1. `start` ノードが1つだけある。
2. `match` 以外のノードから出る線は1本以下。
3. `match` から出る線すべてに `when` があり、`else` は最後にある。
4. 条件式が参照しているのは、上流の `question` か `::パラメーター` だけ。
5. `id` と `version` の文字種が仕様どおり。
6. 閉路が無く、すべてのノードに `start` からたどり着ける。
7. 判定のあるスキーマなら、すべての道が `result` で終わっている。`result` から線を出していない。
8. 3本以上の線が集まるノードの手前には `merge` を置き、`result` に入る線は1本にしている。
9. `count` の `var` と、条件式の `$変数` は `vars` に定義してある。`interrupt` には線を入れておらず、その `when` は設問を参照していない。
10. 条件で `select` の設問と比べている文字列は、すべてその設問の `options` の `value` にある。`else` の無い `match` では、すべての選択肢がどれかの線に当てはまる。
11. 式で `設問id.名前` と書いた名前は、その設問のすべての選択肢の `data` にある。

## 依頼内容

次の内容でスキーマYAMLを作ってください。

(ここに作りたい質問リストの内容を書く)
