<!-- 変数・パラメーターを使っているノードの一覧。クリックでそのノードへ(図とYAMLの両方) -->
<script lang="ts">
	import type { RefUsers } from '#lib/core/schema.ts';
	import type { Schema } from '#lib/core/types.ts';
	import { nodeKind } from '#lib/labels.ts';

	let {
		schema,
		users,
		onpick
	}: {
		schema: Schema;
		users: RefUsers;
		onpick: (id: string) => void;
	} = $props();

	const byId = $derived(new Map(schema.nodes.map((n) => [n.id, n])));
	const groups = $derived(
		[
			{ key: 'write', title: '書き換えるノード', ids: users.writes },
			{ key: 'read', title: '条件で読むノード', ids: users.reads }
		].filter((g) => g.ids.length)
	);
</script>

<div class="usage">
	{#each groups as g (g.key)}
		<p class="group {g.key}">{g.title}<span>{g.ids.length}</span></p>
		<ul>
			{#each g.ids as id (id)}
				{@const node = byId.get(id)}
				{#if node}
					{@const kind = nodeKind(node)}
					<li>
						<button class={g.key} onclick={() => onpick(id)} title="図とYAMLでこのノードを表示">
							<span class="icon"><kind.icon size={12} strokeWidth={2} /></span>
							<code>{id}</code>
							<span class="label">{node.label ?? kind.label}</span>
						</button>
					</li>
				{/if}
			{/each}
		</ul>
	{:else}
		<p class="none">まだどのノードでも使われていません</p>
	{/each}
</div>

<style>
	.usage {
		padding: 4px 10px 10px;
		border-top: 1px dashed var(--line);
	}
	.group {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 8px 0 4px;
		font-size: 11px;
		font-weight: 600;
	}
	.group.write {
		color: var(--teal);
	}
	.group.read {
		color: var(--violet);
	}
	.group span {
		color: var(--muted);
		font-weight: 400;
	}
	ul {
		display: flex;
		flex-direction: column;
		gap: 3px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	button {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		padding: 4px 6px;
		border: 1px solid transparent;
		border-radius: 6px;
		background: var(--surface-2);
		font-size: 11.5px;
		text-align: left;
		cursor: pointer;
	}
	button:hover {
		border-color: var(--line-strong);
		background: var(--surface);
	}
	.icon {
		display: flex;
		color: var(--muted);
	}
	button.write .icon {
		color: var(--teal);
	}
	button.read .icon {
		color: var(--violet);
	}
	code {
		font-weight: 600;
	}
	.label {
		overflow: hidden;
		color: var(--muted);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.none {
		margin: 8px 0 0;
		color: var(--muted);
		font-size: 11.5px;
	}
</style>
