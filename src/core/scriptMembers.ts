import { isTag, type Element } from 'domhandler';
import { decodeAttribute } from './designEdit';
import { parseXmlDom } from './xfdl';

export interface FormMember {
	id: string;
	tag: string;
	kind: 'component' | 'object' | 'page' | 'bind';
}

export interface FormMemberIndex {
	root: FormMember[];
	byScope: Map<string, FormMember[]>;
	typeByPath: Map<string, string>;
}

function children(element: Element | undefined): Element[] {
	return element?.children.filter(isTag) ?? [];
}

function child(element: Element | undefined, tag: string): Element | undefined {
	return children(element).find(node => node.name === tag);
}

function baseLayout(owner: Element): Element | undefined {
	const layouts = children(child(owner, 'Layouts')).filter(node => node.name === 'Layout');
	return layouts.find(node => !node.attribs.name) ?? layouts[0];
}

let cached: { xml: string; result: FormMemberIndex } | undefined;

/** Indexes the members exposed by the Form and its containers in Script. */
export function extractFormMembers(xml: string): FormMemberIndex {
	if (cached?.xml === xml) {
		return cached.result;
	}
	const result: FormMemberIndex = { root: [], byScope: new Map(), typeByPath: new Map() };
	const fdl = parseXmlDom(xml).find(isTag);
	const form = fdl?.name === 'FDL' ? child(fdl, 'Form') : undefined;
	if (form) {
		result.root = visitForm(form, '');
		collect(children(child(form, 'Bind')), 'bind', '', result.root);
	}
	cached = { xml, result };
	return result;

	function visitForm(owner: Element, path: string) {
		const members: FormMember[] = [];
		result.byScope.set(path, members);
		if (path) {
			result.typeByPath.set(path, 'Form');
		}
		collect(children(baseLayout(owner)), 'component', path, members);
		collect(children(child(owner, 'Objects')), 'object', path, members);
		return members;
	}

	function collect(nodes: Element[], kind: FormMember['kind'], scope: string, members: FormMember[]) {
		for (const node of nodes) {
			const id = decodeAttribute(node.attribs.id ?? '');
			if (!id) {
				continue;
			}
			const path = scope ? `${scope}.${id}` : id;
			members.push({ id, tag: node.name, kind });
			result.typeByPath.set(path, node.name);
			if (kind === 'page' || (kind === 'component' && ['Div', 'PopupDiv', 'View'].includes(node.name))) {
				visitForm(node, `${path}.form`);
			} else if (kind === 'component' && node.name === 'Tab') {
				const pages: FormMember[] = [];
				result.byScope.set(path, pages);
				collect(children(child(node, 'Tabpages')).filter(page => page.name === 'Tabpage'), 'page', path, pages);
			}
		}
	}
}
