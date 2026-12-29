import { elementRange, insertChildren, planAttributes, removeElement } from '../../core/designEdit';
import type { TextEditPlan } from '../../core/xfdl';
import { notify } from '../store';
import { allocator, baseLayout, captionProperty, copyItems, defaults, deletionBlock, indices, inspectable, newComponent, newPage, pasteItems, type Component } from './components';
import { dropColumn, insertInto } from './datasetTools';
import { findItem } from './formModel';
import { renameComponent } from './renameComponent';
import type { DesignModel } from './useDesignModel';

// Each editor webview has its own component clipboard, retained across tab changes.
let clipboard: { items: ReturnType<typeof copyItems>; parent: string; repeat: number } | undefined;

const noLayout = '기본 Layout이 있는 영역에만 추가할 수 있습니다.';

function report(error: unknown, fallback: string) {
	notify(error instanceof Error ? error.message : fallback, true);
}

/** Edits that add, remove or rename whole components. */
export function componentCommands(model: DesignModel) {
	const { xml, form, selection, active, apply, select, setTool, pages, setPages } = model;

	function insert(parent: Element, path: string, entries: { id: string; xml: string }[]) {
		const layout = baseLayout(parent);
		if (!layout) {
			notify(noLayout, true);
			return false;
		}
		const ok = apply(insertChildren(xml, indices(layout), 'Layout', entries.map(entry => entry.xml)));
		if (ok) {
			select(entries.map(entry => path + '/' + entry.id));
			setTool(undefined);
		}
		return ok;
	}

	/** Adds a new component at a point of the Form or of a container. */
	function place(type: string, x: number, y: number, container?: Component) {
		if (!form) {
			return;
		}
		const parent = container?.element ?? form.element;
		const [width, height] = defaults.get(type)!;
		const layout = baseLayout(parent);
		if (layout) {
			const { id, taborder } = allocator(layout)(type);
			insert(parent, container?.key ?? form.id, [{ id, xml: newComponent(type, id, taborder, { x, y, width, height }) }]);
			return;
		}
		const range = container && !parent.hasAttribute('url') && !parent.children.length
			? elementRange(xml, indices(parent), parent.tagName) : undefined;
		if (!container || !range || xml.slice(range.end - 2, range.end) !== '/>') {
			notify(noLayout, true);
			return;
		}
		const id = type + '00';
		const child = newComponent(type, id, '0', { x, y, width, height });
		const content = '><Layouts><Layout>' + child + '</Layout></Layouts></' + parent.tagName + '>';
		if (apply([{ start: range.end - 2, end: range.end, text: content }])) {
			select([container.key + '/' + id]);
			setTool(undefined);
		}
	}

	function selectAll() {
		if (form) {
			select(form.items.filter(item => defaults.has(item.element.tagName) && item.attrs.visible !== 'false').map(item => item.key));
		}
	}

	function copy() {
		if (!active || !selection.every(item => defaults.has(item.element.tagName))) {
			return false;
		}
		try {
			const ordered = [...selection].sort((a, b) =>
				a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
			clipboard = { items: copyItems(xml, ordered), parent: active.key.slice(0, active.key.lastIndexOf('/')), repeat: 0 };
			return true;
		} catch (error) {
			report(error, '복사할 수 없습니다.');
			return false;
		}
	}

	function paste() {
		if (!form || !clipboard) {
			return;
		}
		const parent = clipboard.parent === form.id ? form.element : findItem(form.items, clipboard.parent)?.element;
		const layout = parent && baseLayout(parent);
		if (!parent || !layout) {
			notify('복사한 요소의 원래 Layout을 찾을 수 없습니다.', true);
			return;
		}
		try {
			if (insert(parent, clipboard.parent, pasteItems(layout, clipboard.items, clipboard.repeat))) {
				clipboard.repeat++;
			}
		} catch (error) {
			report(error, '붙여 넣을 수 없습니다.');
		}
	}

	// Deleting a page moves the later ones, so tabindex has to keep pointing at the same page.
	function keepOpenPage(): TextEditPlan[] {
		const page = active?.element.tagName === 'Tabpage' ? active.element : undefined;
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

	function remove() {
		if (!active || !selection.every(item => inspectable(item.element.tagName))) {
			return;
		}
		const reason = deletionBlock(selection);
		if (reason) {
			notify(reason, true);
			return;
		}
		const edits = selection.map(item => removeElement(xml, indices(item.element), item.element.tagName));
		if (edits.every(edit => edit !== undefined) && apply([...edits, ...keepOpenPage()])) {
			select([]);
		}
	}

	function cut() {
		// Components that cannot be deleted must not replace the clipboard. `remove` explains why.
		if (selection.length && (deletionBlock(selection) || copy())) {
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
		if (!form) {
			return;
		}
		try {
			const { edits, notice } = renameComponent(xml, form.element, item, to);
			if (apply(edits)) {
				const next = item.key.slice(0, item.key.lastIndexOf('/') + 1) + to;
				const move = (key: string) => key === item.key || key.startsWith(item.key + '/') ? next + key.slice(item.key.length) : key;
				setPages(Object.fromEntries(Object.entries(pages).map(([tab, page]) => [move(tab), move(page)])));
				select([next]);
				notify(notice);
			}
		} catch (error) {
			report(error, 'ID를 바꿀 수 없습니다.');
		}
	}

	function addPage(tab: Component) {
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

	return { place, writeCaption, selectAll, selectParent, canPaste: Boolean(clipboard), copy, cut, paste, remove, rename, addPage, bindColumn };
}
