import { coordinates, elementRange, planAttributes, positionChanges, referenceOf, validPosition } from '../../core/designEdit';
import type { Rect } from '../../core/layout';

export const defaults = new Map<string, [number, number]>([
	['Button', [100, 32]], ['Static', [100, 28]], ['Edit', [140, 28]], ['MaskEdit', [140, 28]],
	['TextArea', [180, 80]], ['CheckBox', [120, 24]], ['Radio', [160, 32]], ['Combo', [140, 28]],
	['Div', [220, 140]], ['Grid', [320, 160]], ['Tab', [300, 200]], ['PopupDiv', [220, 100]], ['GroupBox', [300, 200]],
	['Calendar', [150, 28]], ['Spin', [120, 28]], ['MultiCombo', [200, 28]], ['ListBox', [170, 100]], ['CheckBoxSet', [170, 100]],
	['ImageViewer', [100, 100]], ['ProgressBar', [200, 16]], ['Menu', [400, 28]], ['FileUpload', [280, 28]], ['FileDownload', [120, 32]],
	['WebBrowser', [300, 200]], ['TextField', [250, 60]], ['MultiLineTextField', [250, 90]], ['DateField', [250, 60]],
	['SpinField', [250, 60]], ['SelectField', [250, 60]],
]);

// Attributes that connect a component to a list Dataset.
const items = { dataset: 'innerdataset', columns: ['codecolumn', 'datacolumn'] };
export const listFields: Record<string, { dataset: string; columns: string[] }> = {
	Grid: { dataset: 'binddataset', columns: [] },
	Combo: items, Radio: items, MultiCombo: items, ListBox: items, CheckBoxSet: items, SelectField: items,
	Menu: { dataset: 'innerdataset', columns: ['idcolumn', 'captioncolumn', 'levelcolumn'] },
};

const inputs = new Set(['Edit', 'MaskEdit', 'TextArea', 'CheckBox', 'Radio', 'Combo', 'Calendar', 'Spin', 'MultiCombo', 'ListBox',
	'CheckBoxSet', 'TextField', 'MultiLineTextField', 'DateField', 'SpinField', 'SelectField']);

// The property that shows a column's value. Containers and lists such as Grid have none.
export function valueProperty(type: string) {
	if (inputs.has(type)) {
		return 'value';
	}
	return ['Button', 'Static', 'GroupBox', 'FileDownload'].includes(type) ? 'text'
		: type === 'ProgressBar' ? 'pos' : type === 'ImageViewer' ? 'image' : undefined;
}

// A Tabpage has properties and events, but its Tab decides the position.
export function inspectable(type: string) {
	return defaults.has(type) || type === 'Tabpage';
}

export interface Component {
	key: string;
	/** Runtime path from the Form. Components inside a Div or Tabpage belong to its own form. */
	path: string;
	element: Element;
	rect: Rect;
	children: Component[];
	parent: { width: number; height: number };
	siblings: Map<string, Rect>;
	attrs: Record<string, string>;
}

/** The attribute that holds the caption of a component, if it has one. */
export function captionProperty(type: string) {
	return ['Button', 'Static', 'CheckBox', 'GroupBox', 'FileDownload', 'Tabpage'].includes(type) ? 'text' : undefined;
}

export function movable(item: Component) {
	const { attrs } = item;
	return defaults.has(item.element.tagName)
		&& [attrs.left, attrs.width, attrs.right].filter(Boolean).length === 2
		&& [attrs.top, attrs.height, attrs.bottom].filter(Boolean).length === 2
		&& coordinates.every(key => !attrs[key] || validPosition(attrs[key]));
}

/** The rectangle after dragging a handle such as `se`, or the whole component without one. */
export function resize({ x, y, width, height }: Rect, handle: string, dx: number, dy: number): Rect {
	if (!handle) {
		return { x: x + dx, y: y + dy, width, height };
	}
	const left = handle.includes('w') ? Math.min(dx, width - 1) : 0;
	const top = handle.includes('n') ? Math.min(dy, height - 1) : 0;
	return {
		x: x + left,
		y: y + top,
		width: Math.max(1, width - left + (handle.includes('e') ? dx : 0)),
		height: Math.max(1, height - top + (handle.includes('s') ? dy : 0)),
	};
}

export function indices(node: Element): number[] {
	const path: number[] = [];
	while (node.parentElement) {
		path.unshift([...node.parentElement.children].indexOf(node));
		node = node.parentElement;
	}
	return path;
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

export function newPage(id: string) {
	return '<Tabpage id="' + id + '" text="' + id + '"><Layouts><Layout/></Layouts></Tabpage>';
}

export function newComponent(type: string, id: string, tab: string, rect: Rect) {
	const label = ['Button', 'Static', 'CheckBox', 'GroupBox', 'FileDownload'].includes(type) ? ' text="' + id + '"' : '';
	const start = '<' + type + ' id="' + id + '" taborder="' + tab + '"' + label +
		' left="' + rect.x + '" top="' + rect.y + '" width="' + rect.width + '" height="' + rect.height + '"';
	if (type === 'Div' || type === 'PopupDiv') {
		return start + '><Layouts><Layout/></Layouts></' + type + '>';
	}
	if (type === 'Tab') {
		return start + ' tabindex="0"><Tabpages>' + newPage('Tabpage1') + newPage('Tabpage2') + '</Tabpages></Tab>';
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
			const reference = referenceOf(raw);
			const target = reference && names.get(reference);
			if (target) {
				values[key] = raw.replace(reference, () => target.id);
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
	const form = scope.closest('Form')!;
	const uses = (value: string | null) => items.some(({ path }) => value === path || value?.startsWith(path + '.'));
	if ([...form.querySelectorAll(':scope > Bind > BindItem')].some(node => uses(node.getAttribute('compid')))) {
		return 'Bind 탭에서 이 컴포넌트와 내부 요소의 바인딩을 먼저 삭제해 주세요.';
	}
	const user = [...form.querySelectorAll('AnimationItem')].find(node => uses(node.getAttribute('componentid')))
		?? [...scope.querySelectorAll('PanelItem')].find(node => node.closest('Layout')?.parentElement?.parentElement === scope
			&& ids.has(node.getAttribute('componentid') ?? '') && !items.some(item => item.element.contains(node)));
	if (user) {
		return (user.parentElement?.parentElement?.id || user.tagName) + '에서 이 컴포넌트를 사용 중입니다. Source에서 ' + user.tagName + '을 먼저 정리해 주세요.';
	}
	for (const node of scope.querySelectorAll(':scope > Layouts > Layout > *')) {
		if (node.parentElement === layout && ids.has(node.id)) {
			continue;
		}
		const linked = coordinates.some(key => {
			const reference = referenceOf(node.getAttribute(key));
			return reference !== undefined && ids.has(reference);
		});
		if (linked || ids.has(node.id)) {
			return (node.id || node.tagName) + '의 좌표 또는 보조 레이아웃 참조를 먼저 정리해 주세요.';
		}
	}
}
