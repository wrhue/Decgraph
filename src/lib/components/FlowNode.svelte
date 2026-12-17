<script lang="ts" module>
	import type { Node } from '@xyflow/svelte';
	import type { NodeDef } from '#lib/core/types.ts';

	export interface Branch {
		/** ソケットの下に出す名前(1, 2, … / else) */
		name: string;
		when: string;
		/** 再生中にこの枝を通ったか */
		taken: boolean;
	}

	export type FlowNodeData = {
		node: NodeDef;
		/** 再生中の状態 */
		state: 'idle' | 'visited' | 'current';
		problem: 'error' | 'warning' | null;
		/** マウスが乗っている線の端にあるノード */
		linked: boolean;
		/** 注目中の変数・パラメーターとの関係。write = 書き換える、read = 条件で読む、dim = 無関係 */
		spot: 'write' | 'read' | 'dim' | null;
		width: number;
		height: number;
		/** match のみ。出力ソケットの並び */
		branches: Branch[];
		/** merge のみ。入力ソケットの並び(taken = 再生中にここから来た) */
		inputs: { taken: boolean }[];
	};
	export type FlowNodeType = Node<FlowNodeData, 'dg'>;
</script>

<script lang="ts">
	import { Handle, Position, type NodeProps } from '@xyflow/svelte';
	import { nodeKind } from '#lib/labels.ts';

	let { data }: NodeProps<FlowNodeType> = $props();
	const node = $derived(data.node);
	const kind = $derived(nodeKind(node));
	const isMatch = $derived(node.type === 'match');
	const isSimple = $derived(node.type === 'match' || node.type === 'merge');
	// 分岐が無い match にも、線の行き先が無いことがわかるよう空のソケットを1つ出す
	const sockets = $derived(
		data.branches.length ? data.branches : [{ name: '', when: '', taken: false }]
	);
	function hexagon(w: number, h: number) {
		const p = 1; // 線の太さぶん内側に描く
		const tip = 18;
		const mid = h / 2;
		return `M ${tip} ${p} L ${w - tip} ${p} L ${w - p} ${mid} L ${w - tip} ${h - p} L ${tip} ${h - p} L ${p} ${mid} Z`;
	}
	const socketX = (i: number) => `${((i + 0.5) / sockets.length) * 100}%`;
</script>

<div
	class="node {node.type} {data.state}"
	class:error={data.problem === 'error'}
	class:warning={data.problem === 'warning'}
	class:linked={data.linked}
	class:spot-write={data.spot === 'write'}
	class:spot-read={data.spot === 'read'}
	class:dim={data.spot === 'dim'}
	title={node.type === 'question' ? undefined : node.label ? `${node.id} — ${node.label}` : node.id}
	style:width="{data.width}px"
	style:height="{data.height}px"
>
	{#if node.type === 'merge'}
		<!-- Houdini の merge のような横長の入力バー。線はバーの上に横並びでつながる -->
		<span class="merge-bar" aria-hidden="true"></span>
		{#each data.inputs.length ? data.inputs : [{ taken: false }] as input, i (i)}
			<Handle
				type="target"
				position={Position.Top}
				id={`in${i}`}
				class={input.taken ? 'taken' : ''}
				style={`left: ${((i + 0.5) / Math.max(1, data.inputs.length)) * 100}%`}
				isConnectable={false}
			/>
		{/each}
	{:else if node.type !== 'start' && node.type !== 'interrupt'}
		<Handle type="target" position={Position.Top} />
	{/if}

	{#if data.spot === 'write' || data.spot === 'read'}
		<span class="spot-tag">{data.spot === 'write' ? '書き換え' : '読み取り'}</span>
	{/if}

	{#if isMatch}
		<!-- 左右がとがった六角形。とがり具合は幅によらず一定 -->
		<svg class="shape" viewBox="0 0 {data.width} {data.height}" aria-hidden="true">
			<path d={hexagon(data.width, data.height)} />
		</svg>
	{/if}

	<div class="body">
		<span class="icon"><kind.icon size={isMatch ? 15 : 14} strokeWidth={2} /></span>
		{#if isSimple}
			<!-- 分岐・合流は形とソケットで意味がわかるので、種類名だけ。label と uid はマウスを乗せると見える -->
			<span class="simple-kind">{kind.label}</span>
		{:else}
		<div class="text">
			<div class="head">
				<!-- 条件式から参照するのは設問だけなので、uid は設問にだけ出す(他はマウスを乗せると見える) -->
				{#if node.type === 'question'}<span class="id">{node.id}</span>{/if}
				<span class="kind">{kind.label}</span>
			</div>
			{#if node.type === 'count'}
				<div class="label" title={node.label}>
					{#if node.byText}
						<code title={node.byText}>${node.var} {node.assign ? '=' : '+='} 式</code>{node.label ? ` ${node.label}` : ''}
					{:else}
						<code>${node.var} {(node.by ?? 1) < 0 ? '−' : '+'}{Math.abs(node.by ?? 1)}</code>{node.label ? ` ${node.label}` : ''}
					{/if}
				</div>
			{:else if node.type === 'interrupt'}
				<div class="label" title={node.label}>{node.label ?? '条件を満たしたら即ここへ'}</div>
				<code class="cond" title={node.when}>{node.when ?? '(条件なし)'}</code>
			{:else if node.label}
				<div class="label" title={node.label}>{node.label}</div>
			{/if}
		</div>
		{/if}
	</div>

	{#if isMatch}
		{#each sockets as b, i (i)}
			<Handle
				type="source"
				position={Position.Bottom}
				id={`b${i}`}
				class={b.taken ? 'taken' : b.name ? '' : 'empty'}
				style={`left: ${socketX(i)}`}
				isConnectable={false}
			/>
			<span class="socket-name" class:taken={b.taken} style:left={socketX(i)} title={b.when}>
				{b.name}
			</span>
		{/each}
	{:else if node.type !== 'result'}
		<Handle type="source" position={Position.Bottom} isConnectable={false} />
	{/if}
</div>

<style>
	.node {
		position: relative;
		display: flex;
		align-items: center;
		padding: 0 12px;
		border: 1px solid var(--line-strong);
		border-radius: 10px;
		background: var(--surface);
		box-shadow: var(--shadow-sm);
		font-size: 12px;
		transition:
			border-color 0.15s,
			box-shadow 0.15s;
	}
	.node:hover {
		box-shadow: var(--shadow);
	}
	.body {
		position: relative;
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		width: 100%;
	}
	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 30px;
		height: 30px;
		border-radius: 8px;
		background: var(--accent-soft);
		color: var(--accent);
	}
	.text {
		flex: 1;
		min-width: 0;
		line-height: 1.35;
	}
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
	}
	.id {
		overflow: hidden;
		font-family: var(--mono);
		font-size: 12.5px;
		font-weight: 600;
		text-overflow: ellipsis;
	}
	.kind {
		flex: none;
		color: var(--muted);
		font-size: 10.5px;
	}
	.label {
		margin-top: 1px;
		overflow: hidden;
		color: var(--text-2);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* 質問: 質問文は2行まで折り返し、それ以上は … で切る(高さは layout.ts の見積もりで決まる) */
	.node.question .label {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		white-space: normal;
		overflow-wrap: anywhere;
	}

	/* 開始: 丸いピル型、緑 */
	.node.start {
		border-radius: 999px;
	}
	.node.start .icon {
		border-radius: 50%;
		background: var(--ok-soft);
		color: var(--ok);
	}

	/* 加算: 水色の小さなカプセル。通ると変数が増える */
	.node.count {
		padding: 0 12px;
		border: 1.5px solid var(--teal-line);
		border-radius: 999px;
		background: var(--teal-soft);
	}
	.node.count .icon {
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--teal);
		color: #fff;
	}
	.node.count .kind {
		color: var(--teal);
		font-weight: 600;
	}
	.node.count .label code {
		color: var(--teal);
		font-weight: 600;
	}

	/* 割り込み: ローズ色。入力ソケットがなく、条件を満たすとどこからでも飛んでくる入口 */
	.node.interrupt {
		border: 1.5px dashed var(--rose);
		border-radius: 12px;
		background: linear-gradient(180deg, var(--rose-soft), var(--surface));
	}
	.node.interrupt .icon {
		background: var(--rose);
		color: #fff;
	}
	.node.interrupt .kind {
		color: var(--rose);
		font-weight: 600;
	}
	.node.interrupt .cond {
		display: block;
		margin-top: 3px;
		overflow: hidden;
		color: var(--rose-text);
		font-size: 10.5px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.node.interrupt.visited,
	.node.interrupt.current {
		border-style: solid;
		box-shadow: 0 0 0 4px rgb(244 63 94 / 0.2);
	}

	/* 合流: 紫のカプセル型。入力ごとに上辺へソケットを並べる */
	.node.merge {
		--merge: var(--violet);
		justify-content: center;
		padding: 0 14px;
		border: 1.5px solid var(--violet-line);
		border-radius: 999px;
		background: var(--violet-soft);
	}
	.node.merge .body {
		justify-content: center;
		width: auto;
		gap: 8px;
	}
	.node.merge .icon {
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--merge);
		color: #fff;
	}
	.simple-kind {
		font-size: 15px;
		font-weight: 700;
		letter-spacing: 0.04em;
		white-space: nowrap;
	}
	.node.merge .simple-kind {
		color: var(--merge);
	}
	.node.match .simple-kind {
		color: var(--match);
	}
	.node.match .body {
		justify-content: center;
		width: auto;
	}
	.merge-bar {
		position: absolute;
		top: -6px;
		right: 18px;
		left: 18px;
		height: 10px;
		border: 1.5px solid var(--merge);
		border-radius: 5px;
		background: var(--violet-bar);
	}
	.node.merge.visited .merge-bar,
	.node.merge.current .merge-bar {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	/* 線の行き先(ソケット)は見せず、バーの上の位置だけ使う。通ってきた入力だけ印を付ける */
	.node.merge :global(.svelte-flow__handle-top) {
		top: -1px;
		width: 14px;
		height: 6px;
		border: none;
		border-radius: 3px;
		background: transparent;
	}
	.node.merge :global(.svelte-flow__handle-top.taken) {
		background: var(--accent);
	}
	.node.merge.visited {
		border-color: var(--accent);
		background: var(--accent-softer);
	}

	/* 判定: 緑の帯付き。行き止まりなので下にソケットは無い */
	.node.result {
		border-color: var(--ok-line);
		border-left: 4px solid var(--ok);
		background: var(--ok-softer);
	}
	.node.result .icon {
		background: var(--ok);
		color: #fff;
	}
	.node.result .kind {
		color: var(--ok);
		font-weight: 600;
	}
	.node.result .label {
		color: var(--text);
		font-weight: 600;
	}
	.node.result.current,
	.node.result.visited {
		border-color: var(--ok);
		background: var(--ok-soft);
		box-shadow: 0 0 0 4px rgb(22 163 74 / 0.2);
	}
	.node.result.visited .icon {
		background: var(--ok);
	}

	/* 分岐: 六角形、琥珀色。枠と背景は SVG で描く */
	.node.match {
		--match: var(--amber);
		--match-soft: var(--amber-soft);
		justify-content: center;
		padding: 0 26px 12px;
		border: none;
		border-radius: 0;
		background: none;
		box-shadow: none;
		filter: drop-shadow(0 1px 2px rgb(15 23 42 / 0.08));
	}
	.node.match:hover {
		filter: drop-shadow(0 3px 8px rgb(15 23 42 / 0.12));
	}
	.shape {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.shape path {
		fill: var(--match-soft);
		stroke: var(--match);
		stroke-width: 1.5;
		stroke-linejoin: round;
	}
	.node.match .icon {
		background: var(--match);
		color: #fff;
	}
	.node.match .kind {
		color: var(--match);
		font-weight: 600;
	}
	.socket-name {
		position: absolute;
		bottom: 12px;
		transform: translateX(-50%);
		padding: 0 5px;
		border-radius: 999px;
		color: var(--note-text);
		font-family: var(--mono);
		font-size: 10px;
		font-weight: 600;
		line-height: 15px;
		pointer-events: auto;
	}
	.socket-name.taken {
		background: var(--accent);
		color: #fff;
	}

	/* ソケット */
	.node :global(.svelte-flow__handle) {
		width: 10px;
		height: 10px;
		border: 2px solid var(--surface);
		background: #9aa3b2;
	}
	.node.match :global(.svelte-flow__handle-bottom) {
		width: 13px;
		height: 13px;
		background: var(--match);
	}
	.node.match :global(.svelte-flow__handle.empty) {
		border: 2px dashed var(--match);
		background: var(--surface);
	}
	.node :global(.svelte-flow__handle.taken) {
		background: var(--accent);
	}

	/* 再生中 */
	.node.visited {
		border-color: var(--accent-line-strong);
		background: var(--accent-softer);
	}
	.node.match.visited .shape path {
		stroke: var(--accent);
	}
	.node.current {
		border-color: var(--accent);
		box-shadow: 0 0 0 4px var(--accent-ring);
	}
	.node.current .icon {
		background: var(--accent);
		color: #fff;
	}

	/* 問題あり */
	.node.warning {
		border-color: var(--warn);
	}
	.node.error {
		border-color: var(--danger);
		box-shadow: 0 0 0 3px var(--danger-soft);
	}
	.node.match.warning .shape path {
		stroke: var(--warn);
		stroke-dasharray: 4 3;
	}
	.node.match.error .shape path {
		stroke: var(--danger);
		stroke-width: 2;
	}
	.node.match.error {
		box-shadow: none;
	}

	/* 変数・パラメーターの注目 */
	.node.dim {
		opacity: 0.28;
	}
	.node.spot-write:not(.match),
	.node.spot-read:not(.match) {
		box-shadow: 0 0 0 4px rgb(14 116 144 / 0.25);
	}
	.node.spot-write:not(.match) {
		border-color: var(--teal);
	}
	.node.spot-read:not(.match) {
		border-color: var(--violet);
		box-shadow: 0 0 0 4px rgb(124 58 237 / 0.22);
	}
	.node.match.spot-read .shape path {
		stroke: var(--violet);
		stroke-width: 2.6;
	}
	.spot-tag {
		position: absolute;
		top: -9px;
		right: 10px;
		z-index: 2;
		padding: 0 7px;
		border-radius: 999px;
		background: var(--teal);
		color: #fff;
		font-size: 10px;
		font-weight: 600;
		line-height: 17px;
	}
	.node.spot-read .spot-tag {
		background: var(--violet);
	}

	/* マウスが乗っている線の両端 */
	.node.linked:not(.match) {
		border-color: var(--accent-deep);
		box-shadow: 0 0 0 3px rgb(37 99 235 / 0.2);
	}
	.node.match.linked .shape path {
		stroke: var(--accent-deep);
		stroke-width: 2.2;
	}

	:global(.svelte-flow__node.selected) .node:not(.match) {
		border-color: var(--text);
	}
	:global(.svelte-flow__node.selected) .node.match .shape path {
		stroke: var(--text);
		stroke-width: 2;
	}
</style>
