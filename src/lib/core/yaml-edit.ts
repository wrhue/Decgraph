// GUI操作(ノードのドラッグ、条件ビルダー)の結果を、コメントや書式を保ったままYAMLへ書き戻す。
import { isMap, isSeq, parseDocument, type Document } from 'yaml';

function edit(text: string, fn: (doc: Document) => boolean): string {
	const doc = parseDocument(text);
	if (doc.errors.length || !fn(doc)) return text;
	return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}

export function setNodePos(text: string, nodeId: string, pos: [number, number]): string {
	return edit(text, (doc) => {
		const nodes = doc.get('nodes');
		if (!isSeq(nodes)) return false;
		const i = nodes.items.findIndex((n) => isMap(n) && n.get('id') === nodeId);
		if (i < 0) return false;
		const seq = doc.createNode(pos);
		seq.flow = true;
		doc.setIn(['nodes', i, 'pos'], seq);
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
