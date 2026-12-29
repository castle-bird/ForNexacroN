import type { TreeNode } from '../../core/treeFilter';
import { inspectable, type Component } from './components';
import type { FormModel } from './formModel';

export interface OutlineNode extends TreeNode {
	id: string;
	/** cssclass written like a CSS selector, e.g. `.btn_WF_Search`. */
	classes: string;
	hidden: boolean;
	/** Set on elements this extension shows but cannot edit. */
	locked: boolean;
	/** Missing on the Form and on elements that are not components. */
	item?: Component;
	children: OutlineNode[];
}

function describe(element: Element) {
	return {
		type: element.tagName,
		classes: (element.getAttribute('cssclass') ?? '').split(/[\s,]+/).filter(Boolean).map(name => '.' + name).join(''),
		hidden: element.getAttribute('visible') === 'false',
		locked: false,
	};
}

/** The Form with its components, and with the elements that have no place on the canvas. */
export function outlineTree(form: FormModel): OutlineNode {
	const node = (item: Component): OutlineNode => ({
		...describe(item.element), key: item.key, id: item.element.id, locked: !inspectable(item.element.tagName), item,
		children: item.children.map(node),
	});
	const others = [...form.element.querySelectorAll('Trigger, Action, Model, PanelItem')].filter(element => !element.parentElement?.matches('Layout'));
	return {
		...describe(form.element), key: form.id, id: form.id || 'Form',
		children: [
			...form.items.map(node),
			...others.map((element, index) => ({
				...describe(element), key: form.id + '/#' + index, locked: true, children: [],
				id: element.id || element.getAttribute('componentid') || element.getAttribute('name') || element.tagName,
			})),
		],
	};
}

/** The Layout that decides the drawing order of a component. Tab pages have none. */
export function layoutOf(item?: Component) {
	const parent = item?.element.parentElement;
	return parent?.tagName === 'Layout' ? parent : undefined;
}
