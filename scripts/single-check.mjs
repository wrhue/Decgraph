// 単体HTMLのビルド結果を確かめ、decgraph.html として1ファイルだけ残す
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const dir = 'dist-single';
const html = readFileSync(`${dir}/index.html`, 'utf8');
// 外部の JS / CSS を読みに行く参照が残っていたら失敗にする
const external = html.match(/<(script|link)[^>]+(src|href)="(?!data:|#)[^"]+"/g) ?? [];
if (external.length) {
	console.error('単体HTMLに外部ファイルへの参照が残っています:', external);
	process.exit(1);
}
for (const f of readdirSync(dir)) rmSync(`${dir}/${f}`, { recursive: true });
writeFileSync(`${dir}/decgraph.html`, html);
console.log(`${dir}/decgraph.html (${(html.length / 1024).toFixed(0)} KB)`);
