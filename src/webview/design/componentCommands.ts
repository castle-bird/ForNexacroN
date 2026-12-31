import { applyPlans, elementRange, insertChildren, moveElement, planAttributes, removeElement } from '../../core/designEdit';
import { buildGridXml } from '../../core/gridCreate';
import { zOrderViolation } from '../../core/positionBase';
import type { TextEditPlan } from '../../core/xfdl';
import { notify, notifyError } from '../store';
import { allocator, baseLayout, captionProperty, copyItems, componentSize, supportedTypes, deletionBlock, indices, inspectable, newComponent, newPage, pasteItems, type Component } from './components';
import { dropColumn, insertInto } from './datasetTools';
import { findItem, layoutMembers, panelRoot, siblingsOf } from './formModel';
import { auxiliaryBlocked, layoutCommands } from './layoutCommands';
import { renameComponent, renameProblem } from './renameComponent';
import { asContainer, canReparent, drawingOrder, insertIntoContainer, isContainer, moveBetweenContainers, parentContainer, parentKey, reparentBlock, type ContainerTarget, type DropAnchor } from './reparent';
import type { DesignModel } from './useDesignModel';

// Each editor webview has its own component clipboard, retained across tab changes.
let clipboard: { items: ReturnType<typeof copyItems>; parent: string; repeats: Map<string, number> } | undefined;

/** Shape of a Grid placed from the Palette. */
const newGrid = { columns: 3, headRows: 1, bodyRows: 1, summaryRows: 0 };

const noLayout = '기본 Layout이 있는 영역에만 추가할 수 있습니다.';

/** Edits that add, remove or rename whole components. */
export function componentCommands(model: DesignModel) {
	const { xml, form, selection, active, apply, select, setTool, pages, remap } = model;
	const { movePanelItem } = layoutCommands(model);
	/** Step that has to show what is added to the Form. */
	const stepFor = (target: Element) => form && form.stepCount > 1 && target === form.element ? form.stepIndex : undefined;

	/** Adds components given as source lines, which are indented. Copied ones are one entry, because their line breaks can belong to CDATA. */
	function insert(parent: Element, path: string, entries: { id: string; lines: string[] }[]) {
		const layout = baseLayout(parent);
		if (!layout) {
			notify(noLayout, true);
			return false;
		}
		const ok = apply(insertChildren(xml, indices(layout), 'Layout', entries.flatMap(entry => entry.lines)));
		if (ok) {
			select(entries.map(entry => path + '/' + entry.id));
			setTool(undefined);
		}
		return ok;
	}

	/** Adds one new component to the Form or to a container, which can still be without a Layout. */
	function add(type: string, container: Component | undefined, build: (id: string, taborder: string) => string) {
		if (!form) {
			return false;
		}
		const parent = container?.element ?? form.element;
		const layout = baseLayout(parent);
		if (layout) {
			const { id, taborder } = allocator(layout)(type);
			return insert(parent, container?.key ?? form.id, [{ id, lines: build(id, taborder).split('\n') }]);
		}
		const range = container && !parent.hasAttribute('url') && !parent.children.length
			? elementRange(xml, indices(parent), parent.tagName) : undefined;
		if (!container || !range || xml.slice(range.end - 2, range.end) !== '/>') {
			notify(noLayout, true);
			return false;
		}
		const id = type + '00';
		const indent = /^[\t ]*/.exec(xml.slice(xml.lastIndexOf('\n', range.start) + 1))![0];
		const lines = build(id, '0').split('\n');
		const child = lines.length > 1 ? lines.map(line => '\n' + indent + '  ' + line).join('') + '\n' + indent : lines[0];
		const content = '><Layouts><Layout>' + child + '</Layout></Layouts></' + parent.tagName + '>';
		const ok = apply([{ start: range.end - 2, end: range.end, text: content }]);
		if (ok) {
			select([container.key + '/' + id]);
			setTool(undefined);
		}
		return ok;
	}

	/** Adds a new component at a point of the Form or of a container. */
	function place(type: string, x: number, y: number, container?: Component) {
		if (!form || auxiliaryBlocked(form)) {
			return;
		}
		const rect = { x, y, ...componentSize(type, model.objectForTag(type)) };
		const step = stepFor(container?.element ?? form.element);
		add(type, container, (id, taborder) => {
			const xml = type === 'Grid' ? buildGridXml(id, taborder, rect, newGrid) : newComponent(type, id, taborder, rect);
			return step ? applyPlans(xml, planAttributes(xml, [], type, { positionstep: String(step) })) : xml;
		});
	}

	function selectAll() {
		if (form) {
			select(form.shown.filter(item => supportedTypes.has(item.element.tagName) && item.attrs.visible !== 'false').map(item => item.key));
		}
	}

	const canCopy = Boolean(active && selection.every(item => supportedTypes.has(item.element.tagName) && item.element.parentElement === active.element.parentElement));

	/** A component inside a Panel is copied and pasted beside that Panel. */
	const outermost = (item: Component) => form ? panelRoot(form, item) : item;

	function copy() {
		if (!active || !canCopy) {
			return false;
		}
		try {
			clipboard = { items: copyItems(xml, drawingOrder(selection)), parent: parentKey(outermost(active).key), repeats: new Map() };
			return true;
		} catch (error) {
			notifyError(error, '복사할 수 없습니다.');
			return false;
		}
	}

	function paste() {
		if (!form || !clipboard || auxiliaryBlocked(form)) {
			return;
		}
		const intoSelection = !active || isContainer(active) || active.element.tagName === 'Tab';
		const target = intoSelection ? asContainer(form, active, model.selected, pages) : parentContainer(form, outermost(active));
		if (!target) {
			notify('외부 화면(url)이 연결되었거나 편집할 수 없는 영역에는 붙여 넣을 수 없습니다.', true);
			return;
		}
		try {
			const repeat = clipboard.repeats.get(target.key) ?? 0;
			if (pasteInto(target, clipboard.items, repeat, target.key === clipboard.parent)) {
				clipboard.repeats.set(target.key, repeat + 1);
			}
		} catch (error) {
			notifyError(error, '붙여 넣을 수 없습니다.');
		}
	}

	function pasteInto(target: ContainerTarget, items: ReturnType<typeof copyItems>, repeat: number, sameParent: boolean) {
		const entries = pasteItems(target.element, target.layout ?? baseLayout(target.element), items, repeat, sameParent, stepFor(target.element));
		if (!apply(insertIntoContainer(xml, target, entries.map(entry => entry.xml)))) {
			return false;
		}
		select(entries.map(({ id }) => target.key + '/' + id));
		return true;
	}

	function duplicate() {
		const target = form && active && parentContainer(form, outermost(active));
		if (!canCopy || !target || auxiliaryBlocked(form)) {
			return;
		}
		try {
			pasteInto(target, copyItems(xml, drawingOrder(selection)), 0, true);
		} catch (error) {
			notifyError(error, '복제할 수 없습니다.');
		}
	}

	function reparent(items: Component[], target: ContainerTarget, offset?: { dx: number; dy: number }, anchor?: DropAnchor) {
		if (!form || !form.element.contains(target.element) || !items.every(item => form.element.contains(item.element))
			|| !canReparent(items, target) || parentKey(items[0].key) === target.key || auxiliaryBlocked(form)) {
			return;
		}
		const reason = items.some(item => item.element.tagName === 'Panel' && item.children.length)
			? '컴포넌트가 들어 있는 Panel은 다른 영역으로 옮길 수 없습니다. 메뉴의 Panel에서 빼기를 먼저 실행해 주세요.' : reparentBlock(items);
		if (reason) {
			notify(reason, true);
			return;
		}
		try {
			const { edits, paths } = moveBetweenContainers(xml, form, items, target, offset, anchor);
			if (apply(edits)) {
				const keys = new Map(paths.map(({ key, id }) => [key, target.key + '/' + id]));
				remap(keys);
				select(items.map(item => keys.get(item.key)!));
				return true;
			}
		} catch (error) {
			notifyError(error, '다른 영역으로 이동할 수 없습니다.');
		}
	}

	// Deleting a page moves the later ones, so tabindex has to keep pointing at the same page.
	function keepOpenPage({ element }: Component): TextEditPlan[] {
		const page = element.tagName === 'Tabpage' ? element : undefined;
		const tab = page?.parentElement?.parentElement;
		const open = Number(tab?.getAttribute('tabindex'));
		if (!page || !tab || !open) {
			return [];
		}
		const siblings = [...page.parentElement!.children];
		const index = siblings.indexOf(page);
		return index < open || open >= siblings.length - 1
			? planAttributes(xml, indices(tab), 'Tab', { tabindex: String(Math.max(0, open - 1)) }) : [];
	}

	function remove(targets = selection) {
		if (!targets.length || !targets.every(item => inspectable(item.element.tagName)) || auxiliaryBlocked(form)) {
			return;
		}
		const reason = deletionBlock(targets);
		if (reason) {
			notify(reason, true);
			return;
		}
		const edits = targets.map(item => removeElement(xml, indices(item.element), item.element.tagName));
		if (edits.every(edit => edit !== undefined) && apply([...edits, ...keepOpenPage(targets[0])])) {
			// The Tab stays selected, so that more pages can be added or removed.
			const tab = targets[0].element.tagName === 'Tabpage' ? targets[0].key.slice(0, targets[0].key.lastIndexOf('/')) : undefined;
			select(tab ? [tab] : []);
		}
	}

	function cut() {
		// Components that cannot be deleted must not replace the clipboard. `remove` explains why.
		if (selection.length && !auxiliaryBlocked(form) && (deletionBlock(selection) || copy())) {
			remove();
		}
	}

	/** Starts typing the caption on the canvas. */
	function writeCaption() {
		const name = active && selection.length === 1 && captionProperty(active.element.tagName);
		if (!name) {
			return false;
		}
		// A single-line input would drop the line breaks.
		if (/[\r\n]/.test(active.attrs[name] ?? '')) {
			notify('줄바꿈이 있는 글자는 Source에서 수정해 주세요.', true);
		} else {
			model.setWriting(active.key);
		}
		return true;
	}

	function selectParent() {
		const parent = active && findItem(form?.items ?? [], active.key.slice(0, active.key.lastIndexOf('/')));
		if (active) {
			select(parent ? [parent.key] : []);
		}
	}

	function rename(item: Component, to: string) {
		const problem = renameProblem(item, to);
		if (!form || problem) {
			notify(problem ?? '', true);
			return;
		}
		try {
			const { edits, notice } = renameComponent(xml, form.element, item, to);
			if (apply(edits)) {
				const next = item.key.slice(0, item.key.lastIndexOf('/') + 1) + to;
				remap(new Map([[item.key, next]]));
				select([next]);
				notify(notice);
			}
		} catch (error) {
			notifyError(error, 'ID를 바꿀 수 없습니다.');
		}
	}

	/** Changes the drawing order, which is the order of the tags in the Layout. A Panel has its own list. */
	function reorder(item: Component, target: Component | undefined, position: 'before' | 'after') {
		if (!form || !target || auxiliaryBlocked(form)) {
			return;
		}
		const panel = item.panelParent && item.panelParent === target.panelParent ? findItem(form.items, item.panelParent) : undefined;
		if (panel) {
			movePanelItem(panel, item.element.id, target.element.id, position);
			return;
		}
		const edits = moveElement(xml, indices(item.element), indices(target.element), position);
		if (!edits.length) {
			return;
		}
		const siblings = layoutMembers(form, item);
		const nodes = siblings.map(({ element, attrs }) => ({ id: element.id, attrs }));
		const reason = zOrderViolation(nodes, siblings.indexOf(item), siblings.indexOf(target), position);
		if (reason) {
			notify(reason, true);
			return;
		}
		apply(edits);
	}

	/** Moves the selected component one step or all the way. Later components are drawn on top. */
	function layer(to: 'front' | 'forward' | 'backward' | 'back') {
		const siblings = form && active ? siblingsOf(form, active.key) : [];
		const index = siblings.findIndex(item => item === active);
		const target = { front: siblings.length - 1, forward: index + 1, backward: index - 1, back: 0 }[to];
		if (active) {
			reorder(active, siblings[target], target > index ? 'after' : 'before');
		}
	}

	function addPage(tab: Component) {
		if (auxiliaryBlocked(form)) {
			return;
		}
		const used = new Set(tab.children.map(page => page.element.id));
		let n = 1;
		while (used.has('Tabpage' + n)) {
			n++;
		}
		const id = 'Tabpage' + n;
		if (apply(insertInto(xml, tab.element, 'Tabpages', [newPage(id)]))) {
			select([tab.key + '/' + id]);
		}
	}

	/** Binds a Dataset column to the component it was dropped on. */
	function bindColumn(item: Component, id: string, column: string) {
		// The document can change while the column is being dragged.
		if (!form || !model.datasets.some(entry => entry.id === id && entry.columns.includes(column))) {
			notify(id + '.' + column + ' 컬럼을 찾을 수 없습니다.', true);
			return false;
		}
		const plan = dropColumn(xml, form.element, item, id, column);
		if (!plan || (plan.edits.length > 0 && !apply(plan.edits))) {
			return false;
		}
		notify(plan.notice);
		setTool(undefined);
		select([item.key]);
		return true;
	}

	return { place, writeCaption, selectAll, selectParent, canPaste: Boolean(clipboard), canCopy, copy, cut, paste, duplicate, reparent, remove, rename, reorder, layer, addPage, bindColumn };
}
