import { parser } from '@lezer/javascript';
import { preprocessXscript } from './xscript';

const typescript = parser.configure({ dialect: 'ts' });

// Compare the syntax as well as raw tokens, including comments and string contents.
function tokens(text: string): string | undefined {
	const parts: string[] = [];
	let invalid = false;
	typescript.parse(text).iterate({
		enter(node) {
			if (node.type.isError) { invalid = true; }
			parts.push(node.name);
			if (!node.node.firstChild || node.name === 'TemplateString') {
				parts.push(text.slice(node.from, node.to));
				return false;
			}
		},
		leave() { parts.push(')'); },
	});
	return invalid ? undefined : JSON.stringify(parts);
}

export function prepareScript(source: string) {
	const { includes } = preprocessXscript(source);
	let text = source;
	let prefix = '__fnx_include_';
	while (source.includes(prefix)) { prefix += '_'; }
	const markers = includes.map((_, i) => '/*' + prefix + i + '*/');
	for (let i = includes.length - 1; i >= 0; i--) {
		const { start, end } = includes[i];
		text = text.slice(0, start) + markers[i] + text.slice(end);
	}
	return {
		text,
		restore(formatted: string) {
			const original = tokens(text);
			if (!original || original !== tokens(formatted)) { return undefined; }
			for (const [i, { start, end }] of includes.entries()) {
				formatted = formatted.replace(markers[i], () => source.slice(start, end));
			}
			return source.match(/^\s*/)![0] + formatted.trim() + source.match(/\s*$/)![0];
		},
	};
}
