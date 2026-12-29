// From ForWebsquare5 2d25d28 (src/core/links.ts).

/** 저장한 순서대로 놓는다. 저장 뒤에 생긴 탭은 원래 앞 탭 바로 뒤에 둔다 */
export function orderTabs(names: string[], order: readonly string[] = []): string[] {
	const rank = (n: string): number => {
		const i = order.indexOf(n);
		const at = names.indexOf(n);
		return i >= 0 ? i : at > 0 ? rank(names[at - 1]) + 1 / (names.length + 1) : order.length + at;
	};
	return [...names].sort((a, b) => rank(a) - rank(b));
}

/** dragged를 target 앞(after면 뒤)으로 옮긴 순서 */
export function moveTab(names: readonly string[], dragged: string, target: string, after: boolean): string[] {
	if (dragged === target || !names.includes(dragged) || !names.includes(target)) {
		return [...names];
	}
	const rest = names.filter(n => n !== dragged);
	rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, dragged);
	return rest;
}
