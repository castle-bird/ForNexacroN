// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/tree.tsx).
import { useEffect, useMemo, useRef, useState } from 'react';
import { renamedKeys, type TreeNode } from '../../core/treeFilter';

interface FoldState {
	/** Set by the buttons that fold or unfold everything. */
	all?: boolean;
	overrides: Map<string, boolean>;
}

/** Which nodes of a tree are open. */
export function useFold(openByDefault: boolean) {
	const [state, setState] = useState<FoldState>({ overrides: new Map() });
	return useMemo(() => {
		const opened = ({ all, overrides }: FoldState, key: string) => overrides.get(key) ?? all ?? openByDefault;
		return {
			isOpen: (key: string) => opened(state, key),
			toggle: (key: string, open: boolean) =>
				setState(current => ({ ...current, overrides: new Map(current.overrides).set(key, open) })),
			setAll: (all: boolean) => setState({ all, overrides: new Map() }),
			reveal: (keys: readonly string[]) => setState(current => {
				const closed = keys.filter(key => !opened(current, key));
				return closed.length
					? { ...current, overrides: new Map([...current.overrides, ...closed.map(key => [key, true] as const)]) } : current;
			}),
			rename: (names: ReadonlyMap<string, string>) => setState(current => ({
				...current, overrides: new Map([...current.overrides].map(([key, open]) => [names.get(key) ?? key, open])),
			})),
		};
	}, [state, openByDefault]);
}

export type Fold = ReturnType<typeof useFold>;

/** Keeps nodes folded when their ID changes, whether in the tree, in the Property tab, in Source or by Undo. */
export function useFoldRename(fold: Fold, tops: readonly TreeNode[]) {
	const previous = useRef(tops);
	useEffect(() => {
		const names = previous.current === tops ? [] : renamedKeys(previous.current, tops);
		previous.current = tops;
		if (names.length) {
			fold.rename(new Map(names));
		}
	}, [tops, fold]);
}
