// デプロイ: 通常版と単体HTML版を最新のソースでビルドし、単体HTMLを
// build/decgraph.html としてサイトに同梱してから Cloudflare に上げる。
// (メニューの「単一HTML版をダウンロード」がこのファイルを指す)
import { execSync } from 'node:child_process';
import { copyFileSync, statSync } from 'node:fs';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

run('npm run build:single');
run('npx vite build');
copyFileSync('dist-single/decgraph.html', 'build/decgraph.html');
console.log(`build/decgraph.html (${(statSync('build/decgraph.html').size / 1024).toFixed(0)} KB) を同梱しました`);
run('npx wrangler deploy');
