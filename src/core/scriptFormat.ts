import { parser } from '@lezer/javascript';
import { parseExpressionAt } from 'acorn';
import { toLf } from './mergeText';
import { preprocessXscript } from './xscript';

const typescript = parser.configure({ dialect: 'ts' });

function stringValue(raw: string): string {
	try {
		const node = parseExpressionAt(raw, 0, { ecmaVersion: 'latest' });
		if (node.type === 'Literal' && node.end === raw.length && typeof node.value === 'string') {
			return 'value:' + node.value;
		}
	} catch {
		// Preserve malformed or unrecognized literals verbatim.
	}
	return 'raw:' + raw;
}

// Comment placement in the syntax tree can change with indentation.
function tokens(text: string): string | undefined {
	const parts: string[] = [];
	const comments: string[] = [];
	let invalid = false;
	typescript.parse(text).iterate({
		enter(node) {
			if (node.type.isError) {
				invalid = true;
			}
			const raw = () => text.slice(node.from, node.to);
			if (node.name === 'LineComment' || node.name === 'BlockComment') {
				comments.push(raw().split('\n').map(line => line.trim()).filter(Boolean).join('\n'));
				return false;
			}
			parts.push(node.name);
			if (node.name === 'String') {
				node.node.cursor().iterate(child => {
					if (child.type.isError) {
						invalid = true;
					}
				});
				parts.push(stringValue(raw()));
				return false;
			}
			if (node.name === 'TemplateString') {
				parts.push(raw());
			}
			if (!node.node.firstChild) {
				parts.push(raw());
				return false;
			}
		},
		leave() { parts.push(')'); },
	});
	return invalid ? undefined : JSON.stringify([parts, comments]);
}

export function prepareScript(source: string) {
	source = toLf(source).replace(/\r/g, '\n');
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
			formatted = toLf(formatted).replace(/\r/g, '\n');
			for (const marker of markers) {
				const first = formatted.indexOf(marker);
				if (first < 0 || first !== formatted.lastIndexOf(marker)) {
					return undefined;
				}
			}
			const original = tokens(text);
			if (!original || original !== tokens(formatted)) { return undefined; }
			for (const [i, { start, end }] of includes.entries()) {
				formatted = formatted.replace(markers[i], () => source.slice(start, end));
			}
			return source.match(/^\s*/)![0] + formatted.trim() + source.match(/\s*$/)![0];
		},
	};
}
