const containsKey = (parent: string, key: string) => key.startsWith(parent + '/');

export function separateBranch(key: string, from: string) {
	const path = key.split('/');
	const other = from.split('/');
	const split = path.findIndex((part, index) => part !== other[index]);
	return split < 0 ? key : path.slice(0, split + 1).join('/');
}

export function componentsAt(root: ShadowRoot, event: globalThis.PointerEvent) {
	const hits = new Set(root.elementsFromPoint(event.clientX, event.clientY).flatMap(node => {
		const key = node.closest<HTMLElement>('[data-component]')?.dataset.path;
		return key ? [key] : [];
	}));
	const hitKeys = [...hits];
	const leaves = hitKeys.filter(key => !hitKeys.some(other => containsKey(key, other)));
	const [front, ...behind] = leaves;
	if (!behind.length) {
		return leaves;
	}
	const layer = separateBranch(front, behind[0]);
	const node = root.querySelector(`[data-component][data-path="${CSS.escape(layer)}"]`);
	const bounds = node?.getBoundingClientRect();
	const siblings: string[] = [];
	if (bounds) {
		const clip = node?.parentElement?.closest('[data-container]')?.getBoundingClientRect();
		for (let sibling = node?.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
			const key = (sibling as HTMLElement).dataset.path;
			const box = sibling.getBoundingClientRect();
			if (key && Math.max(box.left, bounds.left, clip?.left ?? -Infinity) < Math.min(box.right, bounds.right, clip?.right ?? Infinity)
				&& Math.max(box.top, bounds.top, clip?.top ?? -Infinity) < Math.min(box.bottom, bounds.bottom, clip?.bottom ?? Infinity)) {
				siblings.push(key);
			}
		}
	}
	return [...new Set([layer, ...behind.map(key => separateBranch(key, front)), ...siblings])];
}
