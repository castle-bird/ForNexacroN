import { coordinates, elementRange, planAttributes, positionChanges } from '../../core/designEdit';
import type { Rect } from '../../core/layout';

export const defaults = new Map<string, [number, number]>([
	['Button', [100, 32]], ['Static', [100, 28]], ['Edit', [140, 28]], ['MaskEdit', [140, 28]],
	['TextArea', [180, 80]], ['CheckBox', [120, 24]], ['Radio', [160, 32]], ['Combo', [140, 28]],
	['Div', [220, 140]], ['Grid', [320, 160]],
]);

export interface Component {
	key: string;
	element: Element;
	rect: Rect;
	children: Component[];
	parent: { width: number; height: number };
	siblings: Map<string, Rect>;
	attrs: Record<string, string>;
}

export function indices(node: Element): number[] {
	const path: number[] = [];
	while (node.parentElement) {
		path.unshift([...node.parentElement.children].indexOf(node));
		node = node.parentElement;
	}
	return path;
}

// Components inside a Div belong to its own form at runtime.
export function bindPath(item: Component) {
	return item.key.split('/').slice(1).join('.form.');
}

export function baseLayout(parent: Element) {
	return parent.querySelector(':scope > Layouts > Layout:not([name]), :scope > Layouts > Layout[name=""]');
}

export function allocator(layout: Element) {
	const scope = layout.parentElement!.parentElement!;
	const used = new Set([...scope.querySelectorAll('[id]')].map(node => node.id));
	let tab = 0;
	for (const child of layout.children) {
		tab = Math.max(tab, (Number(child.getAttribute('taborder')) || 0) + 1);
	}
	return (type: string) => {
		let n = 0;
		while (used.has(type + String(n).padStart(2, '0'))) {
			n++;
		}
		const id = type + String(n).padStart(2, '0');
		used.add(id);
		return { id, taborder: String(tab++) };
	};
}

export function newComponent(type: string, id: string, tab: string, rect: Rect) {
	const label = ['Button', 'Static', 'CheckBox'].includes(type) ? ' text="' + id + '"' : '';
	const start = '<' + type + ' id="' + id + '" taborder="' + tab + '"' + label +
		' left="' + rect.x + '" top="' + rect.y + '" width="' + rect.width + '" height="' + rect.height + '"';
	if (type === 'Div') {
		return start + '><Layouts><Layout/></Layouts></Div>';
	}
	if (type === 'Grid') {
		return start + '><Formats><Format id="default"><Columns><Column size="120"/></Columns>' +
			'<Rows><Row band="head" size="28"/><Row size="24"/></Rows><Band id="head"><Cell text="Column0"/></Band>' +
			'<Band id="body"><Cell/></Band></Format></Formats></Grid>';
	}
	return start + '/>';
}

export function copyItems(text: string, items: Component[]) {
	return items.map(item => {
		const type = item.element.tagName;
		const range = elementRange(text, indices(item.element), type);
		if (!range) {
			throw new Error('복사할 요소를 찾을 수 없습니다.');
		}
		const { attrs, rect, parent, siblings } = item;
		return { type, id: item.element.id, attrs, rect, parent, siblings, xml: text.slice(range.start, range.end) };
	});
}

export function pasteItems(layout: Element, clipboard: ReturnType<typeof copyItems>, repeat: number) {
	const allocate = allocator(layout);
	const names = new Map(clipboard.map(item => [item.id, allocate(item.type)]));
	const moving = new Set(names.keys());
	return clipboard.map(item => {
		const identity = names.get(item.id)!;
		const delta = 12 * (repeat + 1);
		const shifted = { ...item.rect, x: item.rect.x + delta, y: item.rect.y + delta };
		const offset = positionChanges(item.attrs, item.rect, shifted, item.parent, item.siblings, moving);
		if (!offset) {
			throw new Error('상대좌표를 확인해 주세요.');
		}
		const values: Record<string, string> = { ...identity, ...offset };
		for (const key of coordinates) {
			const raw = item.attrs[key];
			if (!raw) {
				continue;
			}
			const prefix = raw.split(':')[0];
			const target = names.get(prefix);
			if (raw.includes(':') && target) {
				values[key] = target.id + raw.slice(prefix.length);
			}
		}
		let xml = item.xml;
		for (const edit of planAttributes(xml, [], item.type, values).reverse()) {
			xml = xml.slice(0, edit.start) + edit.text + xml.slice(edit.end);
		}
		return { id: identity.id, xml };
	});
}

export function deletionBlock(items: Component[]) {
	const layout = items[0].element.parentElement!;
	const ids = new Set(items.map(item => item.element.id));
	const scope = layout.parentElement!.parentElement!;
	const paths = items.map(bindPath);
	const bound = [...scope.closest('Form')!.querySelectorAll(':scope > Bind > BindItem')].some(node => {
		const compid = node.getAttribute('compid') ?? '';
		return paths.some(path => compid === path || compid.startsWith(path + '.'));
	});
	if (bound) {
		return 'Bind 탭에서 이 컴포넌트와 내부 요소의 바인딩을 먼저 삭제해 주세요.';
	}
	for (const node of scope.querySelectorAll(':scope > Layouts > Layout > *')) {
		if (node.parentElement === layout && ids.has(node.id)) {
			continue;
		}
		const linked = coordinates.some(key => {
			const value = node.getAttribute(key);
			return value?.includes(':') && ids.has(value.split(':')[0]);
		});
		if (linked || ids.has(node.id)) {
			return (node.id || node.tagName) + '의 좌표 또는 보조 레이아웃 참조를 먼저 정리해 주세요.';
		}
	}
}
