# デプロイ直後に公開サイトが白い画面になった

## 何が起きたか

`npm run deploy` で Cloudflare Workers にデプロイした直後、https://decgraph.wrhue.workers.dev を開くと画面が真っ白だった。
コンソールには次のエラーが出ていた。

- `Failed to fetch dynamically imported module: .../_app/immutable/entry/start.xxxx.js`
- `Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html"`

## 原因

- デプロイ直後は、新しくアップロードした JS ファイルがまだ配信拠点に行き渡っていなかった。数十秒ほどで解消した。
- `wrangler.jsonc` の `not_found_handling: "single-page-application"` があるため、見つからないファイルにも `index.html` が **200** で返る。
  JS の代わりに HTML が返ってきて、モジュールの読み込みに失敗していた。
- 確認の仕方にも問題があった。最初はアセットの HTTP ステータスだけを見ていたので、SPA フォールバックの 200 に隠れて「全部そろっている」と見誤った。

コードの不具合ではなく、デプロイ直後の反映待ちと確認方法の問題。

## 再発防止

- デプロイ後の確認では、ステータスではなく **Content-Type** を見る。JS が `text/javascript` で返るまで待つ。

  ```bash
  for f in $(cd build && find _app -type f -name '*.js'); do curl -s -o /dev/null -w "%{content_type} $f\n" https://decgraph.wrhue.workers.dev/$f; done
  ```

- 白い画面になったら、まず30秒ほど待って再読み込みする。それでも直らなければ、上のコマンドで `text/html` が返っているファイルを探す。
