// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/tree.tsx).
import type { ComponentProps, ReactNode } from 'react';
import { clsx } from 'clsx';
import type { TreeFilter, TreeRow } from '../../core/treeFilter';
import { EditBox } from './editBox';
import { Highlight } from './highlight';

const indent = 10;
/** Left edge of the text of a row at this depth. */
export const rowInset = (depth: number) => 4 + depth * indent;

interface RowViewProps<T> extends ComponentProps<'div'> {
	row: TreeRow<T>;
	icon: string;
	name: string;
	filter?: TreeFilter<T>;
	selected: boolean;
	/** The row the keyboard starts from. */
	current: boolean;
	toggle: () => void;
	/** Set while the name is being typed. */
	rename?: { commit: (id: string) => void; close: () => void };
	/** Shown after the name. */
	children: ReactNode;
}

/** One line of the Outline or of the Objects tree. */
export function TreeRowView<T>({
	row, icon, name, filter, selected, current, toggle, rename, children, className, onDoubleClick, ...rest
}: RowViewProps<T>) {
	const { depth, hasChildren, open } = row;
	const foldable = hasChildren && !filter;
	return (
		<div {...rest} role="treeitem" tabIndex={current ? 0 : -1} data-tree-key={row.key}
			aria-current={current || undefined} aria-selected={selected} aria-expanded={foldable ? open : undefined}
			className={clsx('tree-row', { selected }, className)} style={{ paddingLeft: rowInset(depth) }}
			onDoubleClick={event => {
				if (!(event.target as Element).closest('.chevron, .tree-rename')) {
					onDoubleClick?.(event);
				}
			}}>
			{Array.from({ length: depth }, (_, index) => (
				<span key={index} className="tree-guide" aria-hidden="true" style={{ left: 12 + index * indent }} />
			))}
			<span className={clsx('chevron codicon', open ? 'codicon-chevron-down' : 'codicon-chevron-right', { hidden: !foldable })}
				onClick={event => {
					event.stopPropagation();
					toggle();
				}} />
			<span className={`codicon codicon-${icon} tree-icon`} aria-hidden="true" />
			{rename
				? <EditBox value={name} multiline={false} className="tree-rename" onCommit={rename.commit} onClose={rename.close} />
				: <span className="tree-id"><RowText row={row} filter={filter} text={name} /></span>}
			{children}
		</div>
	);
}

/** Text of a row, with the searched words marked when the row itself is a hit. */
export function RowText<T>({ row, filter, text }: { row: TreeRow<T>; filter?: TreeFilter<T>; text: string }) {
	return <Highlight text={text} terms={filter?.match.has(row.node) ? filter.terms : []} />;
}

/** Small icon after the name that explains the state of a row. */
export function RowBadge({ icon, title }: { icon: string; title: string }) {
	return <span className={`codicon codicon-${icon} tree-badge`} role="img" aria-label={title} title={title} />;
}
