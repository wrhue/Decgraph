import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

/**
 * SINGLE=1 のときは、JS・CSS・アイコンをすべて埋め込んだ1枚の HTML を dist-single/ に出す
 * (npm run build:single)。file:// で直接開けるように、ルーターはハッシュ方式にする。
 */
const single = process.env.SINGLE === '1';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// バックエンドなしのSPAとして出力する
			adapter: single
				? adapter({ pages: 'dist-single', assets: 'dist-single', fallback: 'index.html' })
				: adapter({ fallback: 'index.html' }),
			...(single && {
				output: { bundleStrategy: 'inline' as const },
				// ハッシュ方式では ssr / prerender の指定そのものが禁止なので、
				// +layout.ts の無い単体HTML用のルート(中身は通常のページを使い回す)にする
				files: { routes: 'src/routes-single' },
				router: { type: 'hash' as const }
			})
		})
	],
	// 単体HTMLの中では、自分自身をダウンロードするメニューを出さない
	define: { __SINGLE__: JSON.stringify(single) },
	test: {
		include: ['src/**/*.test.ts']
	}
});
