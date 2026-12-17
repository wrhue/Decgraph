// File System Access API でローカルのYAMLを直接開き、上書き保存する。
// 非対応ブラウザ(Firefox / Safari)では、ファイル選択とダウンロードで代用する。

type PickerWindow = Window & {
	showOpenFilePicker?: (options?: object) => Promise<FileSystemFileHandle[]>;
	showSaveFilePicker?: (options?: object) => Promise<FileSystemFileHandle>;
};

const types = [{ description: 'YAML', accept: { 'application/yaml': ['.yaml', '.yml'] } }];
const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

export interface OpenedFile {
	text: string;
	name: string;
	/** 上書き保存に使う。非対応ブラウザでは null */
	handle: FileSystemFileHandle | null;
}

/** キャンセルされたら null */
export async function openYaml(): Promise<OpenedFile | null> {
	const w = window as PickerWindow;
	if (w.showOpenFilePicker) {
		try {
			const [handle] = await w.showOpenFilePicker({ types });
			const file = await handle.getFile();
			return { text: await file.text(), name: file.name, handle };
		} catch (e) {
			if (isAbort(e)) return null;
			throw e;
		}
	}
	return new Promise((resolve) => {
		const input = document.createElement('input');
		input.type = 'file';
		input.accept = '.yaml,.yml';
		input.oncancel = () => resolve(null);
		input.onchange = async () => {
			const file = input.files?.[0];
			resolve(file ? { text: await file.text(), name: file.name, handle: null } : null);
		};
		input.click();
	});
}

export async function writeYaml(handle: FileSystemFileHandle, text: string): Promise<void> {
	const writable = await handle.createWritable();
	await writable.write(text);
	await writable.close();
}

/** 保存先を選んで書き込む。キャンセルされたら null */
export async function saveYamlAs(
	text: string,
	suggestedName: string
): Promise<{ name: string; handle: FileSystemFileHandle | null } | null> {
	const w = window as PickerWindow;
	if (w.showSaveFilePicker) {
		try {
			const handle = await w.showSaveFilePicker({ suggestedName, types });
			await writeYaml(handle, text);
			return { name: handle.name, handle };
		} catch (e) {
			if (isAbort(e)) return null;
			throw e;
		}
	}
	const url = URL.createObjectURL(new Blob([text], { type: 'application/yaml' }));
	const a = document.createElement('a');
	a.href = url;
	a.download = suggestedName;
	a.click();
	URL.revokeObjectURL(url);
	return { name: suggestedName, handle: null };
}
