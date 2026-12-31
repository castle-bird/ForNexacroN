import type { Bounds } from '../../core/arrange';
import { coordinates } from '../../core/designEdit';
import { fluidLayoutRects, isFluidType, type FluidContainerAttrs } from '../../core/fluidLayout';
import { layoutRects, type Rect } from '../../core/layout';
import { resolveStep } from '../../core/layoutEdit';
import { baseLayout, type Component } from './components';

const tabHeight = 31;

type Attributes = Record<string, string>;
type Owner = { key: string; path: string };
type Size = { width: number; height: number };

export const attributesOf = (node: Element): Attributes => Object.fromEntries([...node.attributes].map(attr => [attr.name, attr.value]));

/** The Layout that a container is edited with. */
export function layoutIn(parent: Element) {
	return baseLayout(parent) ?? parent.querySelector(':scope > Layouts > Layout');
}

const setCount = (attrs: Attributes, keys: string[]) => keys.filter(key => attrs[key]).length;

/** The runtime takes all coordinates of an override together, and ignores them when an axis is incomplete. */
function mergeOverride(base: Attributes, override: Element | undefined, warnings: Set<string>): Attributes {
	const own = override && attributesOf(override);
	if (!own) {
		return base;
	}
	const complete = [['left', 'width', 'right'], ['top', 'height', 'bottom']].every(axis => setCount(own, axis) >= 2);
	if (!complete && setCount(own, [...coordinates])) {
		warnings.add(base.id + '의 보조 레이아웃 좌표가 일부만 있어 실행 화면에서는 기본 레이아웃의 위치로 보일 수 있습니다.');
	}
	const kept = complete ? Object.entries(base).filter(([name]) => !coordinates.some(key => key === name)) : Object.entries(base);
	return { ...Object.fromEntries(kept), ...own };
}

const panelAttrs = (attrs: Attributes): FluidContainerAttrs => ({ ...attrs, type: isFluidType(attrs.type) ? attrs.type : 'horizontal' });

/** Components that each Panel shows. Like the runtime, the first Panel that names a component keeps it. */
function panelMembers(nodes: Element[]) {
	const byId = new Map(nodes.map(node => [node.id, node]));
	const holders = new Map<Element, Element>();
	const members = new Map<Element, Element[]>();
	for (const panel of nodes.filter(node => node.tagName === 'Panel')) {
		members.set(panel, [...panel.querySelectorAll(':scope > Contents > PanelItem')].flatMap(entry => {
			const node = byId.get(entry.getAttribute('componentid') ?? '');
			// A Panel cannot end up inside itself.
			let outer: Element | undefined = panel;
			while (outer && outer !== node) {
				outer = holders.get(outer);
			}
			if (!node || outer || holders.has(node)) {
				return [];
			}
			holders.set(node, panel);
			return [node];
		}));
	}
	return { holders, members };
}

/** What other components can refer to. For a component inside a Panel, the runtime uses its place in the Panel. */
export function placementAttrs(attrs: Attributes, inPanel?: Rect): Attributes {
	return inPanel ? {
		id: attrs.id, left: String(inPanel.x), top: String(inPanel.y), width: String(inPanel.width), height: String(inPanel.height),
	} : attrs;
}

function components(parent: Element, { width, height }: Size, warnings: Set<string>, owner: Owner, auxiliary?: Element): Component[] {
	const layout = layoutIn(parent);
	if (!layout) {
		return [];
	}
	const nodes = [...layout.children].filter(node => node.hasAttribute('id'));
	const overrides = new Map([...auxiliary?.children ?? []].map(node => [node.id, node]));
	const attributes = new Map(nodes.map(node => [node, mergeOverride(attributesOf(node), overrides.get(node.id), warnings)]));
	const { holders, members } = panelMembers(nodes);
	const container = attributesOf(auxiliary ?? layout);
	const siblings = new Map<string, Rect>();

	const flowRects = (items: Element[], size: Size, attrs: FluidContainerAttrs) =>
		fluidLayoutRects(items.map(node => attributes.get(node)!), size.width, size.height, attrs, warnings);

	/** Puts components of a Fluid container in place. */
	function flow(items: Element[], size: Size, attrs: FluidContainerAttrs, holder: Owner, panelParent?: string) {
		const rects = flowRects(items, size, attrs);
		return items.map((node, index) => ({ ...component(node, rects[index], size, holder), fluidChild: true, panelParent }));
	}

	/** Places of the components inside a Panel, including the Panels in it. */
	const insidePanel = (panel: Element, size: Size): [Element, Rect][] => {
		const items = members.get(panel) ?? [];
		return flowRects(items, size, panelAttrs(attributes.get(panel)!))
			.flatMap((rect, index) => [[items[index], rect], ...insidePanel(items[index], rect)]);
	};

	function component(element: Element, rect: Rect, size: Size, holder: Owner): Component {
		siblings.set(element.id, rect);
		const attrs = attributes.get(element)!;
		const self = { key: holder.key + '/' + element.id, path: owner.path + element.id };
		return {
			...self, element, rect, siblings, parent: size, attrs, overrideElement: overrides.get(element.id),
			children: element.tagName === 'Panel'
				? flow(members.get(element)!, rect, panelAttrs(attrs), self, self.key)
				: ownChildren(element, attrs, rect, self, warnings),
		};
	}

	const free = nodes.filter(node => !holders.has(node));
	if (isFluidType(container.type)) {
		return flow(free, { width, height }, { ...container, type: container.type }, owner);
	}
	const place = (inside?: ReadonlyMap<Element, Rect>) => {
		const rects = layoutRects(nodes.map(node => placementAttrs(attributes.get(node)!, inside?.get(node))), width, height, warnings);
		return new Map(nodes.map((node, index) => [node, rects[index]]));
	};
	let rects = place();
	if (holders.size) {
		rects = place(new Map(free.flatMap(node => insidePanel(node, rects.get(node)!))));
	}
	return free.map(node => component(node, rects.get(node)!, { width, height }, owner));
}

/** Components of a container that has its own form. */
function ownChildren(element: Element, attrs: Attributes, rect: Rect, self: Owner, warnings: Set<string>): Component[] {
	const nested = (node: Element, { key, path }: Owner, size: Size) => components(node, size, warnings, { key, path: path + '.form.' });
	if (element.tagName === 'Div' || element.tagName === 'PopupDiv') {
		return nested(element, self, rect);
	}
	if (element.tagName !== 'Tab') {
		return [];
	}
	if (['left', 'right'].includes(attrs.tabposition)) {
		warnings.add(element.id + '의 탭 버튼은 캔버스에서 위쪽에 표시합니다.');
	}
	const strip = Number(attrs.tabbuttonheight) || tabHeight;
	const area = { x: 0, y: attrs.tabposition === 'bottom' ? 0 : strip, width: rect.width, height: Math.max(0, rect.height - strip) };
	return [...element.querySelectorAll(':scope > Tabpages > Tabpage')].map(page => {
		const id = { key: self.key + '/' + page.id, path: self.path + '.' + page.id };
		return { ...id, element: page, rect: area, children: nested(page, id, area), siblings: new Map(), parent: rect, attrs: attributesOf(page) };
	});
}

interface LayoutInfo {
	/** Empty for the default Layout. */
	name: string;
	label: string;
	width: number;
	height: number;
	screenid: string;
	type: string;
	stepcount: number;
	isDefault: boolean;
	element: Element;
}

function layoutInfos(form: Element): LayoutInfo[] {
	const base = layoutIn(form);
	return [...form.querySelectorAll(':scope > Layouts > Layout')].map(element => {
		const attrs = attributesOf(element);
		const isDefault = element === base;
		// The Form can give the size of its default Layout.
		const size = (name: 'width' | 'height') => Number((isDefault && form.getAttribute(name)) || attrs[name] || form.getAttribute(name));
		return {
			name: isDefault ? '' : attrs.name ?? '', label: isDefault ? 'default' : attrs.name ?? '', width: size('width'), height: size('height'),
			screenid: attrs.screenid ?? '', type: isFluidType(attrs.type) ? attrs.type : 'default',
			stepcount: Math.max(1, Math.trunc(Number(attrs.stepcount)) || 1), isDefault, element,
		};
	});
}

/** Shows the Form with one of its Layouts. An unknown name shows the default one. */
export function parseForm(text: string, options?: { layoutName?: string; stepIndex?: number }) {
	const xml = new DOMParser().parseFromString(text, 'application/xml');
	const form = xml.querySelector('FDL > Form');
	if (!form || xml.doctype || xml.querySelector('parsererror')) {
		return;
	}
	const layouts = layoutInfos(form);
	const base = layouts.find(layout => layout.isDefault);
	const activeLayout = layouts.find(({ name }) => options?.layoutName && name === options.layoutName) ?? base;
	const { width, height } = activeLayout ?? { width: Number(form.getAttribute('width')), height: Number(form.getAttribute('height')) };
	if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
		return;
	}
	const isAuxiliaryLayout = activeLayout !== base;
	// A Fluid Layout ignores its steps.
	const stepCount = activeLayout?.type === 'default' ? activeLayout.stepcount : 1;
	const stepIndex = Math.min(Math.max(0, options?.stepIndex ?? 0), stepCount - 1);
	const warnings = new Set<string>();
	const items = components(form, { width, height }, warnings, { key: form.id, path: '' }, isAuxiliaryLayout ? activeLayout?.element : undefined)
		.map((item): Component => ({ ...item, step: resolveStep(item.attrs.positionstep, stepCount) }));
	/** Components of the Form that the current step shows. */
	const shown = stepCount > 1 ? items.filter(({ step }) => step === -1 || step === stepIndex) : items;
	// Expand the scrollable workspace without changing the Form's coordinate system.
	const bounds = { left: 0, top: 0, right: width, bottom: height };
	function includeChildren(children: Component[], x: number, y: number) {
		for (const { rect, attrs, children: nested } of children) {
			if (attrs.visible === 'false') {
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
	includeChildren(shown, 0, 0);
	return {
		element: form, id: form.id, width, height, items, shown, warnings, bounds,
		layouts, baseLayout: base?.element, activeLayout, isAuxiliaryLayout, stepCount, stepIndex,
	};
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

/** The components that share a container with this key, in drawing order. */
export function siblingsOf(form: FormModel, key: string): Component[] {
	return findItem(form.items, key.slice(0, key.lastIndexOf('/')))?.children ?? form.items;
}

/** Step that has to show what is added to the Form. */
export function stepFor(form: FormModel, target: Element) {
	return form.stepCount > 1 && target === form.element ? form.stepIndex : undefined;
}

/** The outermost Panel around a component, or the component itself. It stands in the container that owns the tag. */
export function panelRoot(form: FormModel, item: Component): Component {
	const panel = item.panelParent && findItem(form.items, item.panelParent);
	return panel ? panelRoot(form, panel) : item;
}

/** The components that are written in the same Layout, in source order, including the ones that a Panel shows. */
export function layoutMembers(form: FormModel, item: Component): Component[] {
	const spread = (items: Component[]): Component[] => items.flatMap(entry => entry.element.tagName === 'Panel' ? [entry, ...spread(entry.children)] : entry);
	const order = [...item.element.parentElement?.children ?? []];
	return spread(siblingsOf(form, panelRoot(form, item).key)).sort((a, b) => order.indexOf(a.element) - order.indexOf(b.element));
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
