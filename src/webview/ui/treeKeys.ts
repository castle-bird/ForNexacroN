// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/tree.tsx and src/webview/ui/treePane.tsx).
import { useEffect, useEffectEvent, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import type { TreeRow } from '../../core/treeFilter';
import { keyIn } from '../keys';
import type { Fold } from './treeFold';

const plain = (event: KeyboardEvent | ReactKeyboardEvent) => !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;

/** Moves through a tree with the keys of the VS Code trees. `enter` tells whether it used the key. */
export function navigateTree<T>(event: ReactKeyboardEvent<HTMLElement>, { rows, current, searching, fold, select, enter }: {
	rows: readonly TreeRow<T>[];
	current?: string;
	searching: boolean;
	fold: Fold;
	select: (row: TreeRow<T>) => void;
	enter?: (row: TreeRow<T>) => boolean;
}) {
	if (!plain(event) || (event.target as Element).closest('input')) {
		return;
	}
	const tree = event.currentTarget;
	const index = rows.findIndex(row => row.key === current);
	const row = index < 0 ? undefined : rows[index];
	const expandable = row?.hasChildren && !searching;
	const move = (target?: TreeRow<T>) => {
		if (target) {
			select(target);
			tree.focus({ preventScroll: true });
		}
	};
	const toggle = () => {
		if (row && expandable) {
			fold.toggle(row.key, !row.open);
		}
	};
	const actions: Record<string, () => void> = {
		Home: () => move(rows[0]),
		End: () => move(rows.at(-1)),
		ArrowDown: () => move(rows[index + 1]),
		ArrowUp: () => move(row ? rows[index - 1] : rows.at(-1)),
		ArrowRight: () => expandable && (row.open ? move(rows[index + 1]) : toggle()),
		ArrowLeft: () => expandable && row.open ? toggle()
			: move(row && rows.slice(0, index).reverse().find(other => other.depth < row.depth)),
		Enter: () => row && !enter?.(row) && toggle(),
		' ': toggle,
	};
	if (event.key in actions) {
		event.preventDefault();
		actions[event.key]();
	}
}

/** F2 types a new name in the tree. After a click on the canvas the same key selects the parent instead. */
export function useRenameKey(tree: RefObject<HTMLElement | null>, start: () => boolean) {
	const onKey = useEffectEvent((event: KeyboardEvent) => {
		const [target] = event.composedPath();
		if (event.key === 'F2' && plain(event) && target instanceof Element && !target.closest('input, textarea, select, dialog, .cm-editor')
			&& !keyIn(event, '.fnx-design') && tree.current?.offsetParent && start()) {
			event.preventDefault();
			event.stopPropagation();
		}
	});
	useEffect(() => {
		const listener = (event: KeyboardEvent) => onKey(event);
		window.addEventListener('keydown', listener);
		return () => window.removeEventListener('keydown', listener);
	}, []);
}

export function closeTreeRename(tree: RefObject<HTMLElement | null>, setRenaming: (key: string | undefined) => void) {
	if (document.activeElement?.matches('.tree-rename')) {
		tree.current?.focus({ preventScroll: true });
	}
	setRenaming(undefined);
}
