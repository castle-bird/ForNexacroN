import type { Bounds } from '../../core/arrange';
import { layoutRects, type Rect } from '../../core/layout';
import { baseLayout, type Component } from './components';

const tabHeight = 31;

function components(parent: Element, width: number, height: number, warnings: Set<string>, owner: { key: string; path: string }): Component[] {
	const layout = baseLayout(parent) ?? parent.querySelector(':scope > Layouts > Layout');
	if (!layout) {
		return [];
	}
	const nodes = [...layout.children].filter(node => node.hasAttribute('id'));
	const attributes = nodes.map(node => Object.fromEntries([...node.attributes].map(attr => [attr.name, attr.value])));
	const rects = layoutRects(attributes, width, height, warnings);
	const siblings = new Map(nodes.map((node, i) => [node.id, rects[i]]));
	return nodes.map((element, index) => {
		const rect = rects[index];
		const self = { key: owner.key + '/' + element.id, path: owner.path + element.id };
		const attrs = attributes[index];
		const nested = (node: Element, id: { key: string; path: string }, size: Rect) =>
			components(node, size.width, size.height, warnings, { key: id.key, path: id.path + '.form.' });
		let children: Component[] = [];
		if (element.tagName === 'Div' || element.tagName === 'PopupDiv') {
			children = nested(element, self, rect);
		} else if (element.tagName === 'Tab') {
			if (['left', 'right'].includes(attrs.tabposition)) {
				warnings.add(element.id + '의 탭 버튼은 캔버스에서 위쪽에 표시합니다.');
			}
			const strip = Number(attrs.tabbuttonheight) || tabHeight;
			const area = { x: 0, y: attrs.tabposition === 'bottom' ? 0 : strip, width: rect.width, height: Math.max(0, rect.height - strip) };
			children = [...element.querySelectorAll(':scope > Tabpages > Tabpage')].map(page => {
				const id = { key: self.key + '/' + page.id, path: self.path + '.' + page.id };
				return {
					...id, element: page, rect: area, children: nested(page, id, area), siblings: new Map(),
					parent: rect, attrs: Object.fromEntries([...page.attributes].map(attr => [attr.name, attr.value])),
				};
			});
		}
		return { ...self, element, rect, children, siblings, parent: { width, height }, attrs };
	});
}

export function parseForm(text: string) {
	const xml = new DOMParser().parseFromString(text, 'application/xml');
	const form = xml.querySelector('FDL > Form');
	if (!form || xml.doctype || xml.querySelector('parsererror')) {
		return;
	}
	const layout = form.querySelector(':scope > Layouts > Layout');
	const width = Number(form.getAttribute('width') || layout?.getAttribute('width'));
	const height = Number(form.getAttribute('height') || layout?.getAttribute('height'));
	if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
		return;
	}
	const warnings = new Set<string>();
	const items = components(form, width, height, warnings, { key: form.id, path: '' });
	// Expand the scrollable workspace without changing the Form's coordinate system.
	const bounds = { left: 0, top: 0, right: width, bottom: height };
	function includeChildren(children: Component[], x: number, y: number) {
		for (const { rect, element, children: nested } of children) {
			if (element.getAttribute('visible') === 'false') {
				continue;
			}
			const left = x + rect.x;
			const top = y + rect.y;
			bounds.left = Math.min(bounds.left, left);
			bounds.top = Math.min(bounds.top, top);
			bounds.right = Math.max(bounds.right, left + rect.width);
			bounds.bottom = Math.max(bounds.bottom, top + rect.height);
			includeChildren(nested, left, top);
		}
	}
	includeChildren(items, 0, 0);
	return { element: form, id: form.id, width, height, items, warnings, bounds };
}

export type FormModel = NonNullable<ReturnType<typeof parseForm>>;

export function findItem(items: Component[], key?: string): Component | undefined {
	for (const item of items) {
		const found = item.key === key ? item : findItem(item.children, key);
		if (found) {
			return found;
		}
	}
}

/** The containers around a component, from the Form down. */
export function ancestorKeys(key: string) {
	return key.split('/').slice(1).map((_, index) => key.split('/', index + 1).join('/'));
}

/** The components that share a Layout with this key, in drawing order. */
export function siblingsOf(form: FormModel, key: string): Component[] {
	return findItem(form.items, key.slice(0, key.lastIndexOf('/')))?.children ?? form.items;
}

// Position in the Form, including the containers around the component.
export function boundsOf(items: Component[], key: string, x = 0, y = 0): Bounds | undefined {
	const item = items.find(entry => key === entry.key || key.startsWith(entry.key + '/'));
	if (!item) {
		return undefined;
	}
	const left = x + item.rect.x;
	const top = y + item.rect.y;
	return key === item.key ? { left, top, right: left + item.rect.width, bottom: top + item.rect.height }
		: boundsOf(item.children, key, left, top);
}
