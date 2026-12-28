/** UTF-8 BOM을 제거하고 `<FDL` 루트 요소로 시작하는지 확인한다. */
export function isXfdl(text: string): boolean {
	const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
	const withoutProlog = cleaned.replace(/^(?:\s|<!--[\s\S]*?-->|<\?[\s\S]*?\?>)+/, '');
	return /^<FDL(?:\s|>|\/)/i.test(withoutProlog);
}
