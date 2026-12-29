// From ForWebsquare5 2d25d28 (src/webview/ui/jsApiPane.tsx).

/** Text with the search hits marked. `terms` are lower case. */
export function Highlight({ text, terms }: { text: string; terms: readonly string[] }) {
	if (!terms.length) {
		return text;
	}
	const pattern = new RegExp(`(${terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
	return text.split(pattern).map((part, index) => index % 2 ? <mark key={index} className="tree-hit">{part}</mark> : part);
}
