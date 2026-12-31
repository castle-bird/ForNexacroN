// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/treePane.tsx).
import { useMemo, useRef, useState } from 'react';
import { componentIcon } from '../../core/icons';
import { filterTree, treeRows, type TreeRow } from '../../core/treeFilter';
import { useDesign } from '../design/designContext';
import { isModKey } from '../keys';
import type { FormModel } from '../design/formModel';
import { COLUMN_MIME, DATASET_MIME, objectTree, type ObjectNode } from '../design/objectTree';
import { setDragGhost } from './dragGhost';
import { EmptyState } from './emptyState';
import { ObjectMenu } from './objectMenu';
import { useFoldRename, type Fold } from './treeFold';
import { closeTreeRename, navigateTree, useRenameKey } from './treeKeys';
import { RowBadge, RowText, TreeRowView } from './treeRow';
import { TreeSearch } from './treeSearch';

const isColumn = ({ type }: ObjectNode) => type === 'Column' || type === 'ConstColumn';

/** Datasets with their columns, other invisible objects, and the Datasets of the application. */
export function ObjectList({ form, fold }: { form: FormModel; fold: Fold }) {
	const { globals, openDataset, openSource, renameDataset, copyDataset, paste } = useDesign();
	const [query, setQuery] = useState('');
	const [selected, setSelected] = useState<string>();
	const [renaming, setRenaming] = useState<string>();
	const [menu, setMenu] = useState<{ x: number; y: number; node: ObjectNode }>();
	const tree = useRef<HTMLDivElement>(null);
	const tops = useMemo(() => objectTree(form.element, globals), [form, globals]);
	useFoldRename(fold, tops);
	const filter = useMemo(() => filterTree(tops, node => node.children, node => [node.id, node.detail], query), [tops, query]);
	const rows = useMemo(() => treeRows(tops, fold.isOpen, filter), [tops, fold, filter]);
	const active = rows.find(row => row.key === selected)?.node;

	useRenameKey(tree, () => {
		setRenaming(active?.dataset && active.key);
		return Boolean(active?.dataset);
	});

	function openEditor({ dataset }: ObjectNode) {
		if (dataset) {
			openDataset(dataset.id);
		}
		return Boolean(dataset);
	}

	function pick({ node, key, open, hasChildren }: TreeRow<ObjectNode>) {
		setSelected(key);
		if (hasChildren && !filter && (!open || node.type === 'Global')) {
			fold.toggle(key, !open);
		}
	}

	return (
		<div className="fnx-objects">
			<TreeSearch value={query} placeholder="Dataset·컬럼 검색" label="Objects 검색" onChange={setQuery} onPick={() => {
				setSelected(rows.find(row => filter?.match.has(row.node))?.key);
				tree.current?.focus({ preventScroll: true });
			}} />
			{!tops.length && <EmptyState hint="위의 + 버튼으로 Dataset을 추가할 수 있습니다">등록된 Dataset이 없습니다.</EmptyState>}
			{filter && !rows.length && <EmptyState kind="search" hint="Esc로 검색을 지울 수 있습니다">검색 결과가 없습니다.</EmptyState>}
			<div role="tree" aria-label="Objects" tabIndex={-1} ref={tree} onKeyDown={event => {
				// The name that is being typed keeps its own keys.
				if (event.target instanceof HTMLInputElement) {
					return;
				}
				if (event.key === 'F12' && active?.element) {
					event.preventDefault();
					openSource(active.element);
				} else if (isModKey(event.nativeEvent, 'c') && active?.dataset && active.dataset === active.element) {
					event.preventDefault();
					copyDataset(active.dataset);
				} else if (isModKey(event.nativeEvent, 'v') && !event.repeat) {
					event.preventDefault();
					paste(true);
				}
				navigateTree(event, {
					rows, current: selected, searching: Boolean(filter), fold, select: row => setSelected(row.key), enter: row => openEditor(row.node),
				});
			}}>
				{rows.map(row => {
					const { node, key, open } = row;
					const { bindable, dataset } = node;
					const column = isColumn(node);
					return (
						<TreeRowView key={key} row={row} filter={filter} name={node.id} title={node.hint}
							icon={componentIcon(node.type === 'Global' ? 'Dataset' : node.type)}
							data-dataset={node.type === 'Dataset' ? node.id : undefined} data-column={column ? node.id : undefined}
							data-group={node.type === 'Global' ? 'global-datasets' : undefined}
							className={bindable && 'tree-draggable'} current={selected === key} selected={selected === key}
							toggle={() => fold.toggle(key, !open)}
							rename={renaming === key && dataset ? {
								commit: id => {
									if (renameDataset(dataset, column ? node.element : undefined, id)) {
										setSelected(key.slice(0, key.lastIndexOf('/') + 1) + id);
									}
								},
								close: () => closeTreeRename(tree, setRenaming),
							} : undefined}
							draggable={Boolean(bindable)} onDragStart={bindable ? event => {
								event.dataTransfer.effectAllowed = 'link';
								event.dataTransfer.setData(column ? COLUMN_MIME : DATASET_MIME, column ? JSON.stringify([bindable, node.id]) : bindable);
								setDragGhost(event.dataTransfer, componentIcon(node.type), column ? bindable + '.' + node.id : bindable);
							} : undefined}
							onClick={() => pick(row)} onDoubleClick={() => openEditor(node)}
							onContextMenu={event => {
								event.preventDefault();
								setSelected(key);
								setMenu({ x: event.clientX, y: event.clientY, node });
							}}>
							{node.detail && <span className="tree-meta"><RowText row={row} filter={filter} text={node.detail} /></span>}
							{!dataset && !column && <RowBadge icon="lock" title="읽기 전용" />}
						</TreeRowView>
					);
				})}
			</div>
			{menu?.node.element && (
				<ObjectMenu {...menu} rename={() => setRenaming(menu.node.key)} unfold={() => fold.reveal([menu.node.key])} onClose={() => setMenu(undefined)} />
			)}
		</div>
	);
}
