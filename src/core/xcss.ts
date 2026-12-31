export interface XcssRule {
	selectors: string[];
	/** 1-based line in the .xcss file. */
	line: number;
	values: [name: string, value: string][];
}

export interface XcssFile {
	/** Service URI of the file, such as `theme::blue/theme.xcss`. */
	uri: string;
	rules: XcssRule[];
}

export interface StyleMatch {
	selector: string;
	uri: string;
	line: number;
	/** `mouseover`, `disabled`, ... or empty for the normal state. */
	state: string;
	/** A part inside the component, such as `.body .row .cell`. */
	part: string;
	values: [name: string, value: string][];
}

/** Split outside parentheses and quotes, so `rgb(1,2,3)` and `url("a;b")` stay whole. */
export function splitTop(text: string, separator: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let quote = '';
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (quote) {
			quote = char === quote ? '' : quote;
		} else if (char === '"' || char === '\'') {
			quote = char;
		} else if (char === '(') {
			depth++;
		} else if (char === ')') {
			depth--;
		} else if (char === separator && depth <= 0) {
			parts.push(text.slice(start, i));
			start = i + 1;
		}
	}
	return [...parts, text.slice(start)].map(part => part.trim()).filter(Boolean);
}

export function parseXcss(text: string): XcssRule[] {
	const open = /<(?:CSSData|XCSS)\b[^>]*>\s*<!\[CDATA\[/.exec(text);
	const end = open ? text.indexOf(']]>', open.index + open[0].length) : -1;
	if (!open || end < 0) {
		return [];
	}
	const defines = new Map<string, string>();
	for (const [tag] of text.slice(0, open.index).matchAll(/<Define\b[^>]*>/g)) {
		const get = (name: string) => new RegExp('\\s' + name + '\\s*=\\s*(["\'])(.*?)\\1', 's').exec(tag)?.[2] ?? '';
		defines.set(get('id'), get('value').replaceAll('&quot;', '"').replaceAll('&apos;', '\'')
			.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
	}
	const start = open.index + open[0].length;
	// Blank out comments but keep offsets and line breaks.
	const css = text.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, ' '));
	const rules: XcssRule[] = [];
	let line = text.slice(0, start).split('\n').length;
	let offset = 0;
	let next = 0;
	while (true) {
		const brace = css.indexOf('{', next);
		const close = css.indexOf('}', brace);
		if (brace < 0 || close < 0) {
			return rules;
		}
		const selector = css.slice(next, brace);
		const at = next + selector.search(/\S|$/);
		next = close + 1;
		line += css.slice(offset, at).split('\n').length - 1;
		offset = at;
		rules.push({
			selectors: splitTop(selector.replace(/\[[^\]]*\]/g, state => state.replace(/\s+/g, '')).replace(/\s+/g, ' '), ','),
			line,
			values: splitTop(css.slice(brace + 1, close), ';').flatMap(item => {
				const colon = item.indexOf(':');
				const value = item.slice(colon + 1).trim().replace(/-nexa-define\(\s*--([^)\s]+)\s*\)/g, (raw, id: string) => defines.get(id) ?? raw);
				return colon > 0 ? [[item.slice(0, colon).trim(), value] as [string, string]] : [];
			}),
		});
	}
}

export function classNames(cssclass: string | null | undefined): string[] {
	return (cssclass ?? '').split(/[\s,]+/).filter(Boolean);
}

/**
 * Rules for a component, strongest first. The compiler only emits selectors that start with the component type
 * (`.Button.btn_search`), and drops class-only and container-descendant selectors, so those never match.
 */
export function matchStyles(files: readonly XcssFile[], type: string, classes: readonly string[]): StyleMatch[] {
	const found: (StyleMatch & { weight: number })[] = [];
	for (const { uri, rules } of files) {
		for (const { selectors, line, values } of rules) {
			for (const selector of selectors) {
				const [own, ...inner] = selector.split(' ');
				const [first, ...rest] = [...own.matchAll(/\.([^.[\]:]+)/g)].map(name => name[1]);
				if (first !== type || !rest.every(name => classes.includes(name)) || inner.some(part => /^\.[A-Z]/.test(part))) {
					continue;
				}
				const states = [...own.matchAll(/\[\w+\s*=\s*["']?([^\]"']+)["']?\]/g)].map(state => state[1].trim());
				found.push({
					selector, uri, line, values, part: inner.join(' '), state: states.filter(state => state !== 'enabled').join('+'),
					weight: (selector.match(/[.[]/g) ?? []).length,
				});
			}
		}
	}
	return found.reverse().sort((a, b) => b.weight - a.weight).map(({ weight: _, ...match }) => match);
}

/** `-nexa-text-align` and `border-radius` are written as `textAlign` and `borderRadius` on a component. */
export function propertyOf(name: string) {
	return name.replace(/^-nexa-/, '').replace(/-(\w)/g, (_, char: string) => char.toUpperCase());
}

/** Classes that rules define for a component type. */
export function classesFor(files: readonly XcssFile[], type: string): string[] {
	const names = new Set<string>();
	for (const selector of files.flatMap(file => file.rules).flatMap(rule => rule.selectors)) {
		const [first, ...rest] = [...selector.split(' ')[0].matchAll(/\.([^.[\]:]+)/g)].map(name => name[1]);
		if (first === type) {
			rest.forEach(name => names.add(name));
		}
	}
	return [...names].sort();
}
