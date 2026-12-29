// From ForWebsquare5 2d25d28 (src/core/treeFilter.ts).

/** Tree search result: match holds direct hits, keep holds hits and their ancestors, terms are lowercase tokens to highlight. */
export interface TreeFilter<T> {
	match: Set<T>;
	keep: Set<T>;
	terms: string[];
}

/**
 * Matches nodes whose labels contain every whitespace-separated word (case-insensitive).
 * Returns undefined when the query is blank.
 */
export function filterTree<T>(
	tops: readonly T[],
	childrenOf: (node: T) => readonly T[],
	labelsOf: (node: T) => readonly string[],
	query: string,
): TreeFilter<T> | undefined {
	const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (!terms.length) {
		return undefined;
	}
	const match = new Set<T>();
	const keep = new Set<T>();
	const visit = (node: T): boolean => {
		const text = labelsOf(node).join(' ').toLowerCase();
		const self = terms.every(term => text.includes(term));
		if (self) {
			match.add(node);
		}
		// Walk every child even after a match so all matching descendants are collected.
		const inside = childrenOf(node).map(visit).some(Boolean);
		if (self || inside) {
			keep.add(node);
		}
		return self || inside;
	};
	tops.forEach(visit);
	return { match, keep, terms };
}

export interface TreeNode {
	key: string;
	/** Tag name. */
	type: string;
	children: readonly TreeNode[];
}

/** A visible row of a tree. */
export interface TreeRow<T> {
	node: T;
	key: string;
	depth: number;
	hasChildren: boolean;
	open: boolean;
}

/** The rows of the unfolded nodes, or every hit with its ancestors while searching. */
export function treeRows<T extends { key: string; children: readonly T[] }>(
	tops: readonly T[], isOpen: (key: string) => boolean, filter?: TreeFilter<T>, depth = 0,
): TreeRow<T>[] {
	return tops.filter(node => !filter || filter.keep.has(node)).flatMap(node => {
		const hasChildren = node.children.some(child => !filter || filter.keep.has(child));
		const open = hasChildren && (Boolean(filter) || isOpen(node.key));
		return [
			{ node, key: node.key, depth, hasChildren, open },
			...open ? treeRows(node.children, isOpen, filter, depth + 1) : [],
		];
	});
}

/** Keys changed by renames: a new key with the same tag at the place where the old key was. */
export function renamedKeys(before: readonly TreeNode[], after: readonly TreeNode[]): [string, string][] {
	const list = (nodes: readonly TreeNode[], path = ''): [string, TreeNode][] => nodes.flatMap((node, index) =>
		[[path + index, node] as [string, TreeNode], ...list(node.children, path + index + '/')]);
	const old = list(before);
	const now = new Map(list(after));
	const oldKeys = new Set(old.map(([, node]) => node.key));
	const newKeys = new Set([...now.values()].map(node => node.key));
	return old.flatMap(([path, node]) => {
		const next = now.get(path);
		return next && !newKeys.has(node.key) && !oldKeys.has(next.key) && next.type === node.type
			? [[node.key, next.key] as [string, string]] : [];
	});
}
