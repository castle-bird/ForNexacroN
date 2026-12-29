import { coordinates, planAttributes, referenceOf } from '../../core/designEdit';
import type { TextEditPlan } from '../../core/xfdl';
import { indices, type Component } from './components';
import { idProblem, memberIdProblem, renameScript } from './datasetTools';

export function renameProblem({ element }: Component, id: string) {
	const siblings = element.parentElement!;
	// A Tabpage only has to be unique in its Tab.
	return element.tagName === 'Tabpage'
		? idProblem(id, [...siblings.children].map(node => node.id))
		: memberIdProblem(siblings.parentElement!.parentElement!, id);
}

// `Tab00.Tabpage1.form.Button00` names its event functions `Tab00_Tabpage1_Button00_onclick`.
export function handlerPrefix(path: string) {
	return path.replace(/\.(?:form\.)?/g, '_') + '_';
}

export function renameComponent(xml: string, form: Element, item: Component, to: string) {
	const { element } = item;
	const from = element.id;
	const { path } = item;
	const parentPath = path.slice(0, path.length - from.length);
	const layout = element.parentElement!;
	const owner = layout.parentElement!.parentElement!;

	const prefix = handlerPrefix(parentPath + from);
	const nextPrefix = handlerPrefix(parentPath + to);
	const candidates = new Map([...element.attributes]
		.filter(attr => /^(?:on|can)\w+$/.test(attr.name) && attr.value.startsWith(prefix))
		.map(attr => [attr.value, nextPrefix + attr.value.slice(prefix.length)]));
	const script = renameScript(xml, form, path, to, candidates);

	const edits: TextEditPlan[] = [...script.edits];
	const change = (node: Element, name: string, value: string) =>
		edits.push(...planAttributes(xml, indices(node), node.tagName, { [name]: value }));

	if (element.tagName === 'Tabpage') {
		change(element, 'id', to);
	}
	for (const node of [form, ...form.querySelectorAll('*')]) {
		const parent = node.closest('Layout')?.parentElement?.parentElement;
		if (parent === owner && node.parentElement?.tagName === 'Layout') {
			// Alternative layouts repeat the ID of the base layout component.
			if (node.id === from) {
				change(node, 'id', to);
			}
			for (const key of coordinates) {
				const value = node.getAttribute(key);
				if (value && referenceOf(value) === from) {
					change(node, key, value.replace(from, () => to));
				}
			}
		}
		if (node.tagName === 'PanelItem' && parent === owner && node.getAttribute('componentid') === from) {
			change(node, 'componentid', to);
		}
		const link = node.tagName === 'BindItem' ? 'compid' : node.tagName === 'AnimationItem' ? 'componentid' : undefined;
		const value = link && node.getAttribute(link);
		if (link && value && (value === path || value.startsWith(path + '.'))) {
			change(node, link, parentPath + to + value.slice(path.length));
		}
		for (const attr of node.attributes) {
			const handler = /^(?:on|can)\w+$/.test(attr.name) && script.handlers.get(attr.value);
			if (handler) {
				change(node, attr.name, handler);
			}
		}
	}
	return { edits, notice: script.notice };
}
