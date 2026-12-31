import { applyPlans, coordinates, elementRange, planAttributes, positionChanges, referenceOf, removeElement, validPosition } from '../../core/designEdit';
import { paletteGroups } from '../../core/icons';
import type { MetaObject } from '../../core/metainfoTypes';
import type { Rect } from '../../core/layout';
import { parsePanelItems } from '../../core/layoutEdit';

export const supportedTypes = new Set(Object.values(paletteGroups).flat());

const fallbackSizes = new Map<string, [number, number]>([
	['Button', [100, 32]], ['Static', [100, 28]], ['Edit', [140, 28]], ['MaskEdit', [140, 28]],
	['TextArea', [180, 80]], ['CheckBox', [120, 24]], ['Radio', [160, 32]], ['Combo', [140, 28]],
	['Div', [220, 140]], ['Grid', [320, 160]], ['Tab', [300, 200]], ['PopupDiv', [220, 100]], ['GroupBox', [300, 200]],
	['Calendar', [150, 28]], ['Spin', [120, 28]], ['MultiCombo', [200, 28]], ['ListBox', [170, 100]], ['CheckBoxSet', [170, 100]],
	['ImageViewer', [100, 100]], ['ProgressBar', [200, 16]], ['Menu', [400, 28]], ['FileUpload', [280, 28]], ['FileDownload', [120, 32]],
	['WebBrowser', [300, 200]], ['TextField', [250, 60]], ['MultiLineTextField', [250, 90]], ['DateField', [250, 60]],
	['SpinField', [250, 60]], ['SelectField', [250, 60]],
	['Panel', [300, 120]], ['ListView', [320, 180]], ['DateRangePicker', [260, 60]],
	['BasicChart', [360, 240]], ['BubbleChart', [360, 240]], ['GaugeChart', [240, 200]], ['PieChart', [280, 240]], ['RadarChart', [280, 240]],
	['VideoPlayer', [320, 200]], ['Sketch', [240, 180]], ['GoogleMap', [320, 220]],
]);

export function componentSize(type: string, object?: MetaObject) {
	const [width, height] = fallbackSizes.get(type) ?? [100, 32];
	const positive = (value: number, fallback: number) => Number.isFinite(value) && value > 0 ? value : fallback;
	return { width: positive(Number(object?.defaultWidth), width), height: positive(Number(object?.defaultHeight), height) };
}

/** Components that the canvas shows as a card with their type and ID. */
export const cardTypes = ['ListView', 'DateRangePicker', 'BasicChart', 'BubbleChart', 'GaugeChart', 'PieChart', 'RadarChart', 'VideoPlayer', 'Sketch', 'GoogleMap'];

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
	return supportedTypes.has(type) || type === 'Tabpage';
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
	/** What the shown Layout gives it: the default attributes with the overrides of an auxiliary Layout on top. */
	attrs: Record<string, string>;
	/** The tag in the auxiliary Layout, when that one is shown and overrides this component. */
	overrideElement?: Element;
	/** Step that shows a component of the Form, or -1 for every step. */
	step?: number;
	/** A Fluid Layout or a Panel decides the position. */
	fluidChild?: boolean;
	/** Key of the Panel that shows it. Its tag and its runtime path stay beside the Panel. */
	panelParent?: string;
}

/** The attribute that holds the caption of a component, if it has one. */
export function captionProperty(type: string) {
	return ['Button', 'Static', 'CheckBox', 'GroupBox', 'FileDownload', 'Tabpage'].includes(type) ? 'text' : undefined;
}

export function movable(item: Component) {
	const { attrs } = item;
	return !item.fluidChild && supportedTypes.has(item.element.tagName)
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
	return parent.querySelector(':scope > Layouts > Layout:not([name]), :scope > Layouts > Layout[name=""], :scope > Layouts > Layout[name=default]');
}

export function allocator(layout: Element | null, scope?: Element, preferred: string[] = []) {
	const owner = scope ?? layout?.parentElement?.parentElement;
	const ids = scope ? ':scope > Layouts > Layout > [id], :scope > Objects > [id], :scope > Bind > [id]' : '[id]';
	const used = new Set([...owner?.querySelectorAll(ids) ?? []].map(node => node.id));
	const reserved = new Set(preferred);
	let tab = 0;
	for (const child of layout?.children ?? []) {
		tab = Math.max(tab, (Number(child.getAttribute('taborder')) || 0) + 1);
	}
	return (type: string, keep?: string) => {
		let n = 0;
		const name = () => type + String(n).padStart(2, '0');
		while (used.has(name()) || reserved.has(name())) {
			n++;
		}
		const id = keep && !used.has(keep) ? keep : name();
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
	if (type === 'Panel') {
		return start + ' type="horizontal"><Contents/></Panel>';
	}
	return start + '/>';
}

/** A copied Panel shows the components that were copied with it. The others stay with the first Panel. */
function relinkPanel(xml: string, names: ReadonlyMap<string, Identity>) {
	return parsePanelItems(xml, []).reduceRight((text, { componentid, path }) => {
		const copy = names.get(componentid);
		const removal = copy ? undefined : removeElement(text, path, 'PanelItem');
		return applyPlans(text, copy ? planAttributes(text, path, 'PanelItem', { componentid: copy.id }) : removal ? [removal] : []);
	}, xml);
}

/** A position that cannot be resolved is NaN. */
export function requireRect({ x, y, width, height }: Rect) {
	if (![x, y, width, height].every(Number.isFinite)) {
		throw new Error('위치나 크기를 계산할 수 없습니다. Source에서 좌표를 확인해 주세요.');
	}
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

export type CopiedItem = ReturnType<typeof copyItems>[number];
type Identity = ReturnType<ReturnType<typeof allocator>>;

/** `keepIds` leaves the IDs that are free, because the scripts of the other screen use them. */
export function pasteItems(parent: Element, layout: Element | null, clipboard: CopiedItem[], repeat: number, sameParent: boolean, keepIds: boolean, step?: number) {
	const allocate = allocator(layout, parent, keepIds ? clipboard.map(({ id }) => id) : []);
	const delta = 12 * (repeat + 1);
	const x = sameParent ? 0 : Math.min(...clipboard.map(item => item.rect.x));
	const y = sameParent ? 0 : Math.min(...clipboard.map(item => item.rect.y));
	return placeItems(clipboard, clipboard.map(({ rect }) => ({ ...rect, x: rect.x + delta - x, y: rect.y + delta - y })), (type, id) => allocate(type, keepIds ? id : undefined), sameParent, step);
}

/** Rewrites only the opening tags of copied fragments, leaving their contents intact. `step` is the one that has to show them. */
export function placeItems(items: CopiedItem[], rects: Rect[], allocate: (type: string, id: string) => Identity, sameParent: boolean, step?: number) {
	const names = new Map(items.map(item => [item.id, allocate(item.type, item.id)]));
	const moving = new Set(names.keys());
	const positions = new Map(items.map((item, index) => [item.id, { before: item.rect, after: rects[index] }]));
	return items.map((item, index) => {
		const identity = names.get(item.id)!;
		const rect = rects[index];
		requireRect(rect);
		const offset = sameParent && positionChanges(item.attrs, item.rect, rect, item.parent, item.siblings, moving);
		const values: Record<string, string | undefined> = offset || {
			left: String(rect.x), top: String(rect.y), width: String(rect.width), height: String(rect.height), right: undefined, bottom: undefined,
		};
		for (const key of offset ? coordinates : coordinates.slice(0, 4)) {
			const raw = item.attrs[key] ?? '';
			const reference = referenceOf(raw);
			const target = reference && positions.get(reference);
			if (!target) {
				continue;
			}
			const id = names.get(reference)!.id;
			const axis = key === 'left' ? 'x' : key === 'top' ? 'y' : undefined;
			const difference = axis ? rect[axis] - item.rect[axis] - (target.after[axis] - target.before[axis]) : 0;
			const amount = raw.slice(raw.indexOf(':') + 1);
			if (!difference) {
				values[key] = id + ':' + amount;
			} else {
				const [, number, unit = ''] = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(px|%)?$/.exec(amount) ?? [];
				const extent = axis === 'x' ? target.after.width : target.after.height;
				if (number && (unit !== '%' || extent)) {
					values[key] = id + ':' + Number((Number(number) + (unit === '%' ? difference * 100 / extent : difference)).toFixed(8)) + unit;
				}
			}
		}
		for (const key of sizeLimits) {
			const raw = item.attrs[key]?.trim();
			const reference = referenceOf(raw);
			const target = reference && names.get(reference);
			if (target) {
				values[key] = raw.replace(reference, () => target.id);
			} else if (!sameParent && raw && (reference || raw.endsWith('%'))) {
				const axis = key.endsWith('width') ? 'width' : 'height';
				const extent = reference ? item.siblings.get(reference)?.[axis] : item.parent[axis];
				const amount = raw.slice(raw.indexOf(':') + 1);
				const pixels = amount.endsWith('%') ? Number.parseFloat(amount) * (extent ?? 0) / 100 : Number.parseFloat(amount);
				values[key] = Number.isFinite(pixels) && (!reference || extent !== undefined) ? String(pixels) : undefined;
			}
		}
		if (step !== undefined && item.attrs.positionstep !== '-1') {
			values.positionstep = step ? String(step) : undefined;
		}
		const edits = planAttributes(item.xml, [], item.type, { ...identity, ...values });
		if (!edits.length) {
			throw new Error('컴포넌트의 원문을 수정할 수 없습니다. Source에서 확인해 주세요.');
		}
		const xml = applyPlans(item.xml, edits);
		return { id: identity.id, xml: item.type === 'Panel' ? relinkPanel(xml, names) : xml };
	});
}

const sizeLimits = ['minwidth', 'maxwidth', 'minheight', 'maxheight'];

export function deletionBlock(items: Component[], moving = false) {
	const layout = items[0].element.parentElement!;
	const ids = new Set(items.map(item => item.element.id));
	const scope = layout.parentElement!.parentElement!;
	const form = scope.closest('Form')!;
	const uses = (value: string | null) => items.some(({ path }) => value === path || value?.startsWith(path + '.'));
	if (!moving && [...form.querySelectorAll(':scope > Bind > BindItem')].some(node => uses(node.getAttribute('compid')))) {
		return 'Bind 탭에서 이 컴포넌트와 내부 요소의 바인딩을 먼저 삭제해 주세요.';
	}
	const user = [...form.querySelectorAll('AnimationItem')].find(node => uses(node.getAttribute('componentid')))
		?? [...scope.querySelectorAll('PanelItem')].find(node => node.closest('Layout')?.parentElement?.parentElement === scope
			&& ids.has(node.getAttribute('componentid') ?? '') && !items.some(item => item.element.contains(node)));
	if (user) {
		return (user.parentElement?.parentElement?.id || user.tagName) + '에서 이 컴포넌트를 사용 중입니다. '
			+ (user.tagName === 'PanelItem' ? '메뉴의 Panel에서 빼기를 먼저 실행해 주세요.' : 'Source에서 ' + user.tagName + '을 먼저 정리해 주세요.');
	}
	for (const node of scope.querySelectorAll(':scope > Layouts > Layout > *')) {
		if (node.parentElement === layout && ids.has(node.id)) {
			continue;
		}
		const linked = [...coordinates, ...sizeLimits].some(key => {
			const reference = referenceOf(node.getAttribute(key));
			return reference !== undefined && ids.has(reference);
		});
		if (linked || ids.has(node.id)) {
			return (node.id || node.tagName) + '의 좌표 또는 보조 레이아웃 참조를 먼저 정리해 주세요.';
		}
	}
}
