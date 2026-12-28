import { coordinates, planAttributes } from '../../core/designEdit';
import type { TextEditPlan } from '../../core/xfdl';
import { bindPath, indices, type Component } from './componentTools';
import { renameScript } from './datasetTools';

export function renameComponent(xml: string, form: Element, item: Component, to: string) {
	const { element } = item;
	const from = element.id;
	const path = bindPath(item);
	const parentPath = path.slice(0, path.length - from.length);
	const layout = element.parentElement!;
	const owner = layout.parentElement!.parentElement!;

	const prefix = (parentPath + from).replaceAll('.form.', '_') + '_';
	const nextPrefix = (parentPath + to).replaceAll('.form.', '_') + '_';
	const candidates = new Map([...element.attributes]
		.filter(attr => /^(?:on|can)\w+$/.test(attr.name) && attr.value.startsWith(prefix))
		.map(attr => [attr.value, nextPrefix + attr.value.slice(prefix.length)]));
	const script = renameScript(xml, form, path, to, candidates);

	const edits: TextEditPlan[] = [...script.edits];
	const change = (node: Element, name: string, value: string) =>
		edits.push(...planAttributes(xml, indices(node), node.tagName, { [name]: value }));

	for (const node of form.querySelectorAll('*')) {
		const parent = node.closest('Layout')?.parentElement?.parentElement;
		if (parent === owner && node.parentElement?.tagName === 'Layout') {
			// Alternative layouts repeat the ID of the base layout component.
			if (node.id === from) {
				change(node, 'id', to);
			}
			for (const key of coordinates) {
				const value = node.getAttribute(key);
				if (value?.startsWith(from + ':')) {
					change(node, key, to + value.slice(from.length));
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
