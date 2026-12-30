import { elementRange, insertChildren, planAttributes, removeElement } from '../../core/designEdit';
import type { TextEditPlan } from '../../core/xfdl';
import { activePage } from './canvasItems';
import { allocator, baseLayout, copyItems, deletionBlock, indices, movable, placeItems, type Component } from './components';
import { boundsOf, findItem, type FormModel } from './formModel';

export interface ContainerTarget {
	key: string;
	element: Element;
	layout?: Element;
}

export interface DropAnchor {
	item: Component;
	position: 'before' | 'after';
}

export const parentKey = (key: string) => key.slice(0, key.lastIndexOf('/'));

export function isContainer(item: Component) {
	return ['Div', 'PopupDiv', 'Tabpage'].includes(item.element.tagName);
}

function editableContainer(item: Component) {
	return isContainer(item) && !item.element.hasAttribute('url') && item.attrs.visible !== 'false';
}

/** A Tab row points to its displayed page; a Form row has no component. */
export function asContainer(form: FormModel, item: Component | undefined, selected: string[], pages: Record<string, string>) {
	return item ? inlineTarget(item, selected, pages) : { key: form.id, element: form.element };
}

function inlineTarget(item: Component, selected: string[], pages: Record<string, string>) {
	const container = item.element.tagName === 'Tab' ? activePage(item, selected, pages) : item;
	return container && editableContainer(container) ? container : undefined;
}

export function parentContainer(form: FormModel, item: Component): ContainerTarget | undefined {
	const key = parentKey(item.key);
	const element = key === form.id ? form.element : findItem(form.items, key)?.element;
	const layout = item.element.parentElement;
	if (element && !element.hasAttribute('url') && layout?.tagName === 'Layout' && layout.parentElement?.parentElement === element) {
		return { key, element, layout };
	}
}

export function containerBounds(form: FormModel, { key }: ContainerTarget) {
	return key === form.id ? { left: 0, top: 0, right: form.width, bottom: form.height } : boundsOf(form.items, key)!;
}

/** Walking backwards at each level follows the canvas paint order and respects ancestor clipping. */
export function containerAt(form: FormModel, x: number, y: number, moving: Component[], selected: string[], pages: Record<string, string>) {
	const contains = ({ key }: Component) => {
		const { left, top, right, bottom } = boundsOf(form.items, key)!;
		return left <= x && x < right && top <= y && y < bottom;
	};
	function hit(items: Component[]): Component | undefined {
		for (let index = items.length - 1; index >= 0; index--) {
			const item = items[index];
			if (moving.includes(item) || item.attrs.visible === 'false' || !contains(item)) {
				continue;
			}
			const container = inlineTarget(item, selected, pages);
			if (container && contains(container)) {
				return hit(container.children) ?? container;
			}
		}
	}
	return hit(form.items) ?? { key: form.id, element: form.element };
}

export function canReparent(items: Component[], target: ContainerTarget) {
	return (target.element.tagName === 'Form' || target.element.getAttribute('visible') !== 'false') && items.length > 0
		&& items.every(item => movable(item) && item.element.parentElement === items[0].element.parentElement
		&& !item.element.contains(target.element));
}

export function reparentBlock(items: Component[]) {
	return deletionBlock(items, true);
}

const unsafeSource = '원문을 보존하며 컴포넌트를 편집할 수 없습니다. Source에서 확인해 주세요.';

export function insertIntoContainer(xml: string, target: ContainerTarget, fragments: string[], anchor?: DropAnchor): TextEditPlan[] {
	const { element } = target;
	const layout = target.layout ?? baseLayout(element);
	if (layout) {
		const before = anchor && [...layout.children].indexOf(anchor.item.element) + (anchor.position === 'after' ? 1 : 0);
		if (anchor && anchor.item.element.parentElement !== layout) {
			throw new Error(unsafeSource);
		}
		const edits = insertChildren(xml, indices(layout), 'Layout', fragments, before === layout.children.length ? undefined : before);
		if (edits.length) {
			return edits;
		}
		throw new Error(unsafeSource);
	}
	const layouts = element.querySelectorAll(':scope > Layouts');
	if (anchor || layouts.length > 1 || layouts[0]?.querySelector(':scope > Layout')) {
		throw new Error('기본 Layout을 찾을 수 없습니다. Source에서 레이아웃을 확인해 주세요.');
	}
	const parent = layouts[0] ?? element;
	const range = elementRange(xml, indices(parent), parent.tagName);
	if (!range) {
		throw new Error(unsafeSource);
	}
	const line = xml.lastIndexOf('\n', range.start) + 1;
	const indent = /^[\t ]*/.exec(xml.slice(line))![0].includes('\t') ? '\t' : '  ';
	const wrap = (tag: string, lines: string[]) => ['<' + tag + '>', ...lines.map(raw => indent + raw), '</' + tag + '>'];
	const added = wrap('Layout', fragments);
	const edits = insertChildren(xml, indices(parent), parent.tagName, layouts.length ? added : wrap('Layouts', added));
	if (!edits.length) {
		throw new Error(unsafeSource);
	}
	return edits;
}

/** DOM order is also drawing order. All items passed here are siblings. */
export const drawingOrder = (items: Component[]) => [...items].sort((a, b) =>
	a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);

export function moveBetweenContainers(
	xml: string, form: FormModel, items: Component[], target: ContainerTarget, offset?: { dx: number; dy: number }, anchor?: DropAnchor,
) {
	const box = containerBounds(form, target);
	const ordered = drawingOrder(items);
	const rects = ordered.map(item => {
		const { rect } = item;
		if (offset) {
			const old = boundsOf(form.items, item.key)!;
			return { ...rect, x: Math.round(old.left + offset.dx - box.left), y: Math.round(old.top + offset.dy - box.top) };
		}
		const fits = rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= box.right - box.left && rect.y + rect.height <= box.bottom - box.top;
		return fits ? rect : { ...rect, x: 12, y: 12 };
	});
	const allocate = allocator(target.layout ?? baseLayout(target.element), target.element, ordered.map(item => item.element.id));
	const entries = placeItems(copyItems(xml, ordered), rects, allocate, false,
		form.stepCount > 1 && target.element === form.element ? form.stepIndex : undefined);
	const owner = findItem(form.items, target.key);
	const prefix = owner ? owner.path + '.form.' : '';
	const paths = ordered.map((item, index) => ({
		from: item.path, to: prefix + entries[index].id, key: item.key, id: entries[index].id,
	}));
	const removals = ordered.map(item => removeElement(xml, indices(item.element), item.element.tagName));
	if (!removals.every(edit => edit !== undefined)) {
		throw new Error(unsafeSource);
	}
	const edits = [...removals, ...insertIntoContainer(xml, target, entries.map(entry => entry.xml), anchor)];
	for (const bind of form.element.querySelectorAll(':scope > Bind > BindItem[compid]')) {
		const value = bind.getAttribute('compid')!;
		const change = paths.find(({ from }) => value === from || value.startsWith(from + '.'));
		if (change) {
			const bindEdits = planAttributes(xml, indices(bind), 'BindItem', { compid: change.to + value.slice(change.from.length) });
			if (!bindEdits.length) {
				throw new Error(unsafeSource);
			}
			edits.push(...bindEdits);
		}
	}
	return { edits, paths };
}
