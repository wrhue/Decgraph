# 変数の注目ボタンを押すと画面が 500 エラーになった

## 何が起きたか

変数・パラメーターを使っているノードを図で探す機能を作った直後、開発サーバーで画面全体が「500 Internal Error」になった。
コンソールには `effect_update_depth_exceeded`(Maximum update depth exceeded)が出ていた。

## 原因

指定したノードへ視点を動かす `FlowFocus.svelte` で、`$effect` の中から Svelte Flow の `fitView()` をそのまま呼んでいた。

- `fitView()` は、内部でノードの状態(大きさ・位置)を読み、さらにノードを書き換える。
- その読み取りが effect の依存として追跡されていた。そのため effect が実行されてノードが書き換わるたびに同じ effect が再実行され、無限ループになった。

## 修正

`fitView()` の呼び出しを `untrack()` で包み、effect の依存は `focus`(どのノードに視点を合わせるか)だけにした。

## 再発防止

- `$effect` の中でライブラリの命令的な API(`fitView`、`setViewport` など、内部で状態を読み書きするもの)を呼ぶときは、必ず `untrack()` で包む。
  effect が依存してよいのは、きっかけになる値(ここでは `focus` とその `seq`)だけにする。
- 同じ値でも動かし直したいときは、依存を増やさずに `seq` のような連番を変えて再実行させる。
- 新しい effect を足したら、ブラウザで実際に操作してコンソールに `effect_update_depth_exceeded` が出ていないか確認する。
