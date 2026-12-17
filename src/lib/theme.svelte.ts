// 画面の配色(ライト / ダーク / OS に合わせる)。選んだものは次に開いたときも使う。
// 色そのものは app.css の :root と :root[data-theme='dark'] に定義してある。

export type ThemeMode = 'light' | 'dark' | 'system';

const STORE = 'decgraph.theme';
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

function saved(): ThemeMode {
	try {
		const v = localStorage.getItem(STORE);
		return v === 'dark' || v === 'system' ? v : 'light';
	} catch {
		return 'light';
	}
}

export const theme = $state({ mode: saved(), systemDark: media?.matches ?? false });
media?.addEventListener('change', (e) => (theme.systemDark = e.matches));

/** 実際に使う配色 */
export function resolvedTheme(): 'light' | 'dark' {
	return theme.mode === 'system' ? (theme.systemDark ? 'dark' : 'light') : theme.mode;
}

export function setTheme(mode: ThemeMode) {
	theme.mode = mode;
	try {
		localStorage.setItem(STORE, mode);
	} catch {
		// 保存できなくても、今開いている画面には反映する
	}
}
