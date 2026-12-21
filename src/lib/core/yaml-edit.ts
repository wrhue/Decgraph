// GUI操作の結果を、コメントや書式を保ったままYAMLへ書き戻す。
import { isMap, isScalar, isSeq, parseDocument, Pair, type Document, type YAMLMap } from 'yaml';
import { rewriteRefs, rewriteTemplateRefs, type Ref } from './expr';
import type { ParamType, Scalar } from './types';

function edit(text: string, fn: (doc: Document) => boolean): string {
	const doc = parseDocument(text);
	if (doc.errors.length || !fn(doc)) return text;
	return doc.toString({ lineWidth: 0 });
}

/** nodes の中の、id が一致するノード */
function nodeMap(doc: Document, id: string): YAMLMap | null {
	const nodes = doc.get('nodes');
	if (!isSeq(nodes)) return null;
	const n = nodes.items.find((x) => isMap(x) && String(x.get('id')) === id);
	return isMap(n) ? (n as YAMLMap) : null;
}

export function setNodePos(text: string, nodeId: string, pos: [number, number]): string {
	return edit(text, (doc) => {
		const node = nodeMap(doc, nodeId);
		if (!node) return false;
		const seq = doc.createNode(pos);
		seq.flow = true;
		node.set('pos', seq);
		return true;
	});
}

export function setEdgeWhen(text: string, edgeIndex: number, when: string): string {
	return edit(text, (doc) => {
		if (!isMap(doc.getIn(['edges', edgeIndex]))) return false;
		doc.setIn(['edges', edgeIndex, 'when'], when);
		return true;
	});
}

// ---------------------------------------------------------------- グラフ設定

/** トップレベルの title / version / strict を書き換える。null なら項目ごと消す */
export function setGraphField(
	text: string,
	key: 'title' | 'version' | 'strict',
	value: string | boolean | null
): string {
	return edit(text, (doc) => {
		if (!isMap(doc.contents)) return false;
		if (value === null || value === '') doc.delete(key);
		else if (doc.has(key)) doc.set(key, value);
		else insertBefore(doc, key, value, ['params', 'nodes']);
		return true;
	});
}

/** グラフの id を変え、条件式の `旧id::name` も新しい id に書き換える */
export function renameGraph(text: string, newId: string): string {
	return edit(text, (doc) => {
		if (!isMap(doc.contents)) return false;
		const oldId = doc.get('id');
		doc.set('id', newId);
		rewriteWhens(doc, (ref) =>
			ref.kind === 'param' && ref.graph !== null && ref.graph === oldId ? `${newId}::${ref.name}` : null
		);
		return true;
	});
}

// ---------------------------------------------------------------- パラメーター

export interface ParamFields {
	name: string;
	type: ParamType;
	label?: string;
	default: Scalar | null;
}

function paramsMap(doc: Document): YAMLMap | null {
	const params = doc.get('params');
	return isMap(params) ? params : null;
}

/** トップレベルに key を足す。before に挙げたキーのうち最初に見つかったものの直前に置く */
function insertBefore(doc: Document, key: string, value: unknown, before: string[]) {
	const root = doc.contents as YAMLMap;
	const pair = new Pair(doc.createNode(key), doc.createNode(value));
	const at = root.items.findIndex((p) => isScalar(p.key) && before.includes(String(p.key.value)));
	if (at < 0) root.items.push(pair);
	else root.items.splice(at, 0, pair);
}

function writeParamBody(doc: Document, name: string, f: ParamFields) {
	doc.setIn(['params', name, 'type'], f.type);
	if (f.default === null) doc.deleteIn(['params', name, 'default']);
	else doc.setIn(['params', name, 'default'], f.default);
	if (f.label) doc.setIn(['params', name, 'label'], f.label);
	else doc.deleteIn(['params', name, 'label']);
}

export function addParam(text: string, f: ParamFields): string {
	return edit(text, (doc) => {
		if (!isMap(doc.contents)) return false;
		const body: Record<string, unknown> = { type: f.type };
		if (f.default !== null) body.default = f.default;
		if (f.label) body.label = f.label;
		const params = paramsMap(doc);
		if (params) {
			if (params.has(f.name)) return false;
			params.set(f.name, doc.createNode(body));
		} else {
			doc.delete('params');
			insertBefore(doc, 'params', { [f.name]: body }, ['nodes', 'edges']);
		}
		return true;
	});
}

/**
 * oldName のパラメーターを f の内容にする。名前が変わったときは、
 * 条件式の `::old` `グラフid::old` と、ノードと被らない裸の `old` も新しい名前に書き換える。
 */
export function updateParam(text: string, oldName: string, f: ParamFields): string {
	return edit(text, (doc) => {
		const params = paramsMap(doc);
		const pair = params?.items.find((p) => isScalar(p.key) && p.key.value === oldName);
		if (!params || !pair || !isScalar(pair.key)) return false;
		if (f.name !== oldName) {
			if (params.has(f.name)) return false;
			pair.key.value = f.name;
			const nodeIds = nodeIdSet(doc);
			rewriteWhens(doc, (ref) =>
				ref.name !== oldName
					? null
					: ref.kind === 'param'
						? `${ref.graph ?? ''}::${f.name}`
						: nodeIds.has(oldName)
							? null
							: f.name
			);
		}
		if (!isMap(pair.value)) pair.value = doc.createNode({});
		writeParamBody(doc, f.name, f);
		return true;
	});
}

export function removeParam(text: string, name: string): string {
	return edit(text, (doc) => {
		const params = paramsMap(doc);
		if (!params?.has(name)) return false;
		params.delete(name);
		if (params.items.length === 0) doc.delete('params');
		return true;
	});
}

function nodeIdSet(doc: Document): Set<string> {
	const nodes = doc.get('nodes');
	const ids = new Set<string>();
	if (isSeq(nodes)) for (const n of nodes.items) if (isMap(n)) ids.add(String(n.get('id')));
	return ids;
}

function rewriteWhens(doc: Document, rename: (ref: Ref) => string | null) {
	// match の枝の when、割り込みノードの when、加算の by、判定の文中の {{ }} を書き換える
	const edges = doc.get('edges');
	const nodes = doc.get('nodes');
	const items = [...(isSeq(edges) ? edges.items : []), ...(isSeq(nodes) ? nodes.items : [])];
	for (const e of items) {
		if (!isMap(e)) continue;
		const when = e.get('when');
		if (typeof when === 'string' && when.trim() !== 'else') {
			const next = rewriteRefs(when, rename);
			if (next !== when) e.set('when', next);
		}
		// 加算の by / set の式と、判定の文中の {{ }}
		for (const key of ['by', 'set']) {
			const src = e.get(key);
			if (typeof src !== 'string') continue;
			const next = rewriteRefs(src, rename);
			if (next !== src) e.set(key, next);
		}
		for (const key of ['label', 'description']) {
			const text = e.get(key);
			if (typeof text !== 'string' || !text.includes('{{')) continue;
			const next = rewriteTemplateRefs(text, rename);
			if (next !== text) e.set(key, next);
		}
	}
}

/** nodes の中で id のノードが書かれている範囲(文字位置)。見つからなければ null */
export function locateNode(text: string, id: string): { from: number; to: number } | null {
	const range = nodeMap(parseDocument(text), id)?.range;
	return range ? { from: range[0], to: range[1] } : null;
}

// ---------------------------------------------------------------- 質問ノード

/** 並び順: 新しく足す項目は、この順で自分より前にある項目の直後に置く */
const NODE_KEY_ORDER = ['id', 'type', 'label', 'description', 'help', 'answer', 'required', 'options', 'pos'];

function setNodeKey(doc: Document, node: YAMLMap, key: string, value: unknown) {
	if (node.has(key)) {
		node.set(key, doc.createNode(value));
		return;
	}
	const rank = (k: unknown) => NODE_KEY_ORDER.indexOf(String(isScalar(k) ? k.value : k));
	const mine = rank(key);
	let at = node.items.length;
	for (let i = node.items.length - 1; i >= 0; i--) {
		const r = rank(node.items[i].key);
		if (r >= 0 && r < mine) {
			at = i + 1;
			break;
		}
		if (r > mine) at = i;
	}
	node.items.splice(at, 0, new Pair(doc.createNode(key), doc.createNode(value)));
}

export type NodeField = 'label' | 'description' | 'help' | 'answer' | 'required';

/** ノードの項目を書き換える。null / 空文字なら項目ごと消す。required は true が既定なので true のとき消す */
export function setNodeField(text: string, id: string, key: NodeField, value: string | boolean | null): string {
	return edit(text, (doc) => {
		const node = nodeMap(doc, id);
		if (!node) return false;
		if (value === null || value === '' || (key === 'required' && value === true)) node.delete(key);
		else setNodeKey(doc, node, key, value);
		// 回答の種類を変えたら、前の種類のための入力チェックは合わなくなるので消す
		if (key === 'answer') {
			const keep = value === 'text' ? ['pattern'] : [];
			for (const k of ['min', 'max', 'pattern']) if (!keep.includes(k)) node.delete(k);
		}
		return true;
	});
}

/** 選択肢を書き換える。1件ずつ `{ value, label, help }` の1行で書く。空配列なら項目ごと消す */
export function setNodeOptions(
	text: string,
	id: string,
	options: { value: string | number; label: string; help?: string; data?: Record<string, unknown> }[] | null
): string {
	return edit(text, (doc) => {
		const node = nodeMap(doc, id);
		if (!node) return false;
		if (!options?.length) {
			node.delete('options');
			return true;
		}
		// GUI では help と data を編集しないが、YAML に書いてあれば消さずに残す
		const seq = doc.createNode(
			options.map((o) => ({
				value: o.value,
				...(o.label && o.label !== String(o.value) && { label: o.label }),
				...(o.help && { help: o.help }),
				...(o.data && Object.keys(o.data).length > 0 && { data: o.data })
			}))
		);
		for (const item of seq.items) if (isMap(item)) item.flow = true;
		setNodeKey(doc, node, 'options', seq);
		return true;
	});
}

/** ノードの uid を変え、線の from / to と、条件式の中の参照も新しい uid に書き換える */
export function renameNode(text: string, oldId: string, newId: string): string {
	return edit(text, (doc) => {
		const node = nodeMap(doc, oldId);
		if (!node || nodeIdSet(doc).has(newId)) return false;
		node.set('id', newId);
		const edges = doc.get('edges');
		for (const e of isSeq(edges) ? edges.items : []) {
			if (!isMap(e)) continue;
			if (String(e.get('from')) === oldId) e.set('from', newId);
			if (String(e.get('to')) === oldId) e.set('to', newId);
		}
		rewriteWhens(doc, (ref) => (ref.kind === 'bare' && ref.name === oldId ? newId : null));
		return true;
	});
}

// ---------------------------------------------------------------- テストケースYAML

/** スキーマ側で名前を変えたもの */
export type Renamed = { kind: 'node' | 'param' | 'graph'; from: string; to: string };

/** スキーマで名前を変えたとき、テストケースYAMLに書いてある同じ名前も書き換える。変えるところが無ければ元の文字列のまま */
export function renameInTests(text: string, { kind, from, to }: Renamed): string {
	return edit(text, (doc) => {
		if (!isMap(doc.contents)) return false;
		if (kind === 'graph') {
			if (String(doc.get('schema')) !== from) return false;
			doc.set('schema', to);
			return true;
		}
		let changed = false;
		const renameKey = (map: unknown) => {
			if (!isMap(map) || map.has(to)) return;
			const key = map.items.find((p) => isScalar(p.key) && String(p.key.value) === from)?.key;
			if (!isScalar(key)) return;
			key.value = to;
			changed = true;
		};
		const tests = doc.get('tests');
		for (const t of isSeq(tests) ? tests.items : []) {
			if (!isMap(t)) continue;
			if (kind === 'param') {
				renameKey(t.get('params'));
				continue;
			}
			renameKey(t.get('answers'));
			const expect = t.get('expect');
			if (!isMap(expect)) continue;
			for (const k of ['result', 'interrupted_by']) {
				if (expect.get(k) !== from) continue;
				expect.set(k, to);
				changed = true;
			}
			for (const k of ['asked', 'not_asked']) {
				const list = expect.get(k);
				for (const x of isSeq(list) ? list.items : []) {
					if (!isScalar(x) || x.value !== from) continue;
					x.value = to;
					changed = true;
				}
			}
		}
		return changed;
	});
}
