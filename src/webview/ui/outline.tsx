// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/tree.tsx and src/webview/ui/treePane.tsx).
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ComponentProps, type MouseEvent } from 'react';
import { DndContext, useDraggable } from '@dnd-kit/core';
import { clsx } from 'clsx';
import { componentIcon } from '../../core/icons';
import { filterTree, treeRows, type TreeRow } from '../../core/treeFilter';
import { movable, type Component } from '../design/components';
import { useDesign } from '../design/designContext';
import { ancestorKeys, type FormModel } from '../design/formModel';
import { layoutOf, outlineTree, type OutlineNode } from '../design/outlineTree';
import { parentKey } from '../design/reparent';
import { CheckBadge, useScreenIssues } from './checkBadge';
import { CheckPopup } from './checkPopup';
import { EmptyState } from './emptyState';
import { useOutlineDrag } from './outlineDrag';
import { useFoldRename, type Fold } from './treeFold';
import { closeTreeRename, navigateTree, useRenameKey } from './treeKeys';
import { RowBadge, rowInset, RowText, TreeRowView } from './treeRow';
import { TreeSearch } from './treeSearch';

/** The components of the Form as a tree. */
export function Outline({ form, fold }: { form: FormModel; fold: Fold }) {
	const { selected, active, select, reveal, rename, reorder, reparent, pages, openDefaultEvent, openMenu } = useDesign();
	const [query, setQuery] = useState('');
	const [renaming, setRenaming] = useState<string>();
	const [checkOpen, setCheckOpen] = useState(false);
	const screenIssues = useScreenIssues();
	const tree = useRef<HTMLDivElement>(null);
	const tops = useMemo(() => [outlineTree(form)], [form]);
	useFoldRename(fold, tops);
	const filter = useMemo(() => filterTree(tops, node => node.children, node => [node.id, node.type, node.classes], query), [tops, query]);
	const rows = useMemo(() => treeRows(tops, fold.isOpen, filter), [tops, fold, filter]);
	const { drop, handlers } = useOutlineDrag(tree, rows, form, selected, pages, (item, destination) => {
		const { target, position } = destination;
		const anchor = position === 'between' ? destination.anchor : undefined;
		if (target.key === parentKey(item.key) && anchor) {
			reorder(item, anchor.item, anchor.position);
		} else if (reparent([item], target, undefined, anchor)) {
			fold.reveal([...ancestorKeys(target.key), target.key]);
		}
	});
	const primary = active?.key;
	const current = primary ?? form.id;

	const unfold = useEffectEvent(() => {
		if (primary && !query) {
			fold.reveal(ancestorKeys(primary));
		}
	});
	// Selecting on the canvas also shows the row here. Folding the tree afterwards keeps it folded.
	useEffect(() => {
		unfold();
	}, [primary, query]);
	const shown = rows.some(row => row.key === current);
	useEffect(() => {
		if (shown) {
			tree.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
		}
	}, [current, shown]);

	useRenameKey(tree, () => {
		const node = rows.find(row => row.key === primary)?.node;
		if (!node || node.locked) {
			return false;
		}
		setRenaming(node.key);
		return true;
	});

	/** Ctrl adds or removes one component. Shift takes the rows between. Both stay in one Layout, like on the canvas. */
	function pick({ node: { item } }: TreeRow<OutlineNode>, event: MouseEvent) {
		if ((event.target as Element).closest('.tree-rename')) {
			return;
		}
		tree.current?.focus({ preventScroll: true });
		const together = (other?: Component) => Boolean(other && layoutOf(other) && layoutOf(other) === layoutOf(active));
		if (!item || !active || !(event.shiftKey || event.ctrlKey || event.metaKey)) {
			reveal(item);
		} else if (event.shiftKey) {
			const [from, to] = [active.key, item.key].map(key => rows.findIndex(row => row.key === key)).sort((a, b) => a - b);
			const between = rows.slice(Math.max(from, 0), to + 1).flatMap(row => together(row.node.item) ? row.key : []);
			select([active.key, ...between.filter(key => key !== active.key)]);
		} else if (together(item)) {
			select(selected.includes(item.key) ? selected.filter(key => key !== item.key) : [...selected, item.key]);
		}
	}

	return (
		<div className="fnx-outline">
			<div className="outline-header">
				<TreeSearch value={query} placeholder="ID·유형·cssclass 검색" label="Outline 검색" onChange={setQuery} onPick={() => {
					reveal(rows.find(row => filter?.match.has(row.node))?.node.item);
					tree.current?.focus({ preventScroll: true });
				}} />
				<CheckBadge issues={screenIssues} open={checkOpen} onClick={() => setCheckOpen(!checkOpen)} />
			</div>
			{!rows.length && <EmptyState kind="search" hint="Esc로 검색을 지울 수 있습니다">검색 결과가 없습니다.</EmptyState>}
			<DndContext {...handlers}>
				<div role="tree" aria-label="Outline" tabIndex={-1} ref={tree} onKeyDown={event => navigateTree(event, {
					rows, current, searching: Boolean(filter), fold, select: row => reveal(row.node.item),
				})}>
					{rows.map(row => {
						const { node, key, open } = row;
						const { item } = node;
						const rowIssues = screenIssues.byKey.get(key);
						const severity = rowIssues?.some(issue => issue.severity === 'error') ? 'error' : 'warning';
						const issueTitle = rowIssues?.map(issue => issue.message).join('\n');
						return (
							<DraggableRow key={key} row={row} filter={filter} icon={componentIcon(node.type)} name={node.id} title={key} data-outline={key}
								item={!filter && renaming !== key && item && !node.locked && layoutOf(item) && movable(item) ? item : undefined}
								current={current === key} selected={item ? selected.includes(key) : key === form.id && !selected.length}
								className={clsx({
									'tree-hidden': node.hidden,
									'drop-parent': drop?.position === 'between' && drop.target.key === key,
									'drop-inside': drop?.position === 'inside' && drop.row === key,
								})}
								toggle={() => {
									// The selection must not disappear into a folded row.
									if (open && primary?.startsWith(key + '/')) {
										reveal(item);
									}
									fold.toggle(key, !open);
								}}
								rename={renaming === key && item ? {
									commit: id => rename(item, id),
									close: () => closeTreeRename(tree, setRenaming),
								} : undefined}
								onClick={event => pick(row, event)}
								onDoubleClick={() => item && !node.locked && openDefaultEvent(item)}
								onContextMenu={event => openMenu(event, item)}>
								<span className="tree-type"><RowText row={row} filter={filter} text={node.type} /></span>
								{node.classes && <span className="cls"><RowText row={row} filter={filter} text={node.classes} /></span>}
								{node.hidden && <RowBadge icon="eye-closed" title="숨김 (visible=false)" />}
								{node.locked && <RowBadge icon="lock" title="읽기 전용 컴포넌트 (편집 미지원)" />}
								{issueTitle && <span className={`codicon codicon-${severity} tree-badge badge-${severity}`}
									role="img" aria-label={issueTitle} title={issueTitle} />}
							</DraggableRow>
						);
					})}
					{drop?.position === 'between' && <div className="tree-drop-line" style={{ top: drop.y - 1, left: rowInset(drop.depth) + 16 }} />}
				</div>
			</DndContext>
			{checkOpen && <CheckPopup issues={screenIssues} onClose={() => setCheckOpen(false)} onReveal={key => {
				setQuery('');
				fold.reveal(ancestorKeys(key));
			}} />}
		</div>
	);
}

/** `item` is set on the rows that can be dragged. */
function DraggableRow({ item, className, ...props }: ComponentProps<typeof TreeRowView<OutlineNode>> & { item?: Component }) {
	const { setNodeRef, listeners, isDragging } = useDraggable({ id: props.row.key, data: item, disabled: !item });
	return <TreeRowView {...props} {...listeners} ref={setNodeRef} className={clsx(className, { dragging: isDragging })} />;
}
