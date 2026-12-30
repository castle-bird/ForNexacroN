import { isTag, type Element } from 'domhandler';
import { extractScriptBlock, parseXmlDom, xmlOffsetToScript } from './xfdl';

/** What F12 points at: a project file, or a Form member path such as `Div00.form.Edit00` or `fnSearch`. */
export type Definition = { uri: string } | { path: string };

const fileUri = /^[\w-]+::[^:"'<>|?*]+\.(?:xfdl|xjs)$/i;
const identifier = '[\\p{ID_Start}_$][\\p{ID_Continue}$]*';

export function isFileUri(value: string): boolean {
	return fileUri.test(value);
}

const children = (node: Element | undefined, name?: string) =>
	(node?.children.filter(isTag) ?? []).filter(child => !name || child.name === name);

function layoutOf(owner: Element) {
	const layouts = children(owner, 'Layouts').flatMap(node => children(node, 'Layout'));
	return layouts.find(node => !node.attribs.name) ?? layouts[0];
}

// `Layout` children and Tabpages are the only elements with a runtime path.
function pathOf(node: Element | null): string | undefined {
	const parent = node?.parent as Element | undefined;
	if (!node || !parent) {
		return undefined;
	}
	const owner = parent.parent as Element | undefined;
	if (parent.name === 'Tabpages') {
		const tab = pathOf(owner ?? null);
		return tab && tab + '.' + node.attribs.id;
	}
	if (parent.name !== 'Layout') {
		return pathOf(parent);
	}
	const container = owner?.parent as Element | undefined;
	if (container?.name === 'Form') {
		return node.attribs.id;
	}
	const base = pathOf(container ?? null);
	return base && base + '.form.' + node.attribs.id;
}

export function sourceDefinition(xml: string, position: number): Definition | undefined {
	const block = extractScriptBlock(xml);
	if (block && position >= block.contentStart && position <= block.contentEnd) {
		return scriptDefinition(block.text, xmlOffsetToScript(xml, block, position));
	}
	let node: Element | undefined;
	const visit = (nodes: Element[]) => {
		const inner = nodes.find(entry => entry.startIndex! <= position && position <= entry.endIndex!);
		if (inner) {
			node = inner;
			visit(children(inner));
		}
	};
	visit(parseXmlDom(xml).filter(isTag));
	if (!node) {
		return undefined;
	}
	const own = pathOf(node);
	const tag = xml.slice(node.startIndex!, node.endIndex! + 1);
	const open = /^<(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(tag)?.[0] ?? '';
	for (const match of open.matchAll(/([^\s=/>]+)\s*=\s*(["'])(.*?)\2/gs)) {
		const start = node.startIndex! + match.index;
		if (position < start || position > start + match[0].length) {
			continue;
		}
		const [, name, , value] = match;
		if (isFileUri(value)) {
			return { uri: value };
		}
		if (!value) {
			break;
		}
		if (/^(?:on|can)\w+$/.test(name) || name === 'compid' || /dataset(?:id)?$/.test(name)) {
			return { path: value };
		}
		const reference = /^(?:left|top|right|bottom|width|height)$/.test(name) ? /^([^:]+):/.exec(value)?.[1]
			: name === 'componentid' ? value : undefined;
		if (reference) {
			return { path: own ? own.slice(0, own.lastIndexOf('.') + 1) + reference : reference };
		}
	}
	return own ? { path: own } : undefined;
}

export function scriptDefinition(script: string, position: number): Definition | undefined {
	const start = script.lastIndexOf('\n', position - 1) + 1;
	const end = script.indexOf('\n', position);
	const line = script.slice(start, end < 0 ? undefined : end);
	const at = position - start;
	const covers = (match: RegExpMatchArray) => match.index! <= at && at <= match.index! + match[0].length;
	const literal = [...line.matchAll(/(["'])((?:\\.|(?!\1).)*)\1/g)].find(covers);
	if (literal) {
		return isFileUri(literal[2]) ? { uri: literal[2] } : undefined;
	}
	const chain = [...line.matchAll(new RegExp(identifier + '(?:\\s*\\.\\s*' + identifier + ')*', 'gu'))].find(covers);
	if (!chain) {
		return undefined;
	}
	// Keep the names up to the cursor, so `this.Div00.form.Edit00` can also open Div00.
	const names = [...chain[0].matchAll(new RegExp(identifier, 'gu'))]
		.filter(name => chain.index + name.index <= at).map(name => name[0]);
	const member = names[0] === 'this';
	if (names.length !== 1 && !member) {
		return undefined;
	}
	const path = names.slice(member ? 1 : 0).join('.');
	return path ? { path } : undefined;
}

/** Find a component or object of the Form. `key` is the ID path that Design uses for selection. */
export function locate(xml: string, path: string): { start: number; key?: string } | undefined {
	const form = children(parseXmlDom(xml).filter(isTag)[0], 'Form')[0];
	const names = path.split('.').filter(name => name !== 'form');
	let node: Element | undefined = form;
	for (const name of names) {
		if (!node) {
			break;
		}
		const members: Element[] = node.name === 'Tab' ? children(node, 'Tabpages').flatMap(pages => children(pages)) : children(layoutOf(node));
		node = members.find(member => member.attribs.id === name);
	}
	if (node && node !== form) {
		return { start: node.startIndex!, key: [form.attribs.id, ...names].join('/') };
	}
	const object = children(form, 'Objects').flatMap(objects => children(objects)).find(member => member.attribs.id === path);
	return object && { start: object.startIndex! };
}
