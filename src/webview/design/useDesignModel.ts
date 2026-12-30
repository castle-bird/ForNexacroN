import { useDeferredValue, useMemo, useState } from 'react';
import { planAttributes } from '../../core/designEdit';
import type { TextEditPlan } from '../../core/xfdl';
import { sourceEditor } from '../editor/handles';
import { currentText, notify, useEditorStore } from '../store';
import { indices, type Component } from './components';
import { datasetsOf } from './datasetTools';
import { ancestorKeys, findItem, parseForm } from './formModel';
import { gridControls } from './propertyModel';
import { useOpenDataset } from './useOpenDataset';

/** The parsed form, the selection, and the single entry point for editing the source. */
export function useDesignModel() {
	const text = useEditorStore(currentText) ?? '';
	const visible = useEditorStore(state => state.activeTab === 'design');
	const meta = useEditorStore(state => state.meta);
	const project = useEditorStore(state => state.project);
	const stored = useEditorStore(state => state.selected);
	const setSelected = useEditorStore(state => state.setSelected);
	const gridCells = useEditorStore(state => state.gridCells);
	const setGridCells = useEditorStore(state => state.setGridCells);
	const gridFormats = useEditorStore(state => state.gridFormats);
	const setGridFormat = useEditorStore(state => state.setGridFormat);
	const latest = useMemo(() => text.replace(/\r\n/g, '\n'), [text]);
	// Typing in Source must not wait for the panels to parse the form.
	const deferred = useDeferredValue(latest);
	const xml = visible ? latest : deferred;
	const form = useMemo(() => parseForm(xml), [xml]);
	const globals = project?.globalDatasets;
	const datasets = useMemo(() => form ? datasetsOf(form.element, globals) : [], [form, globals]);

	const [tool, setTool] = useState<string>();
	const [pages, setPages] = useState<Record<string, string>>({});
	/** The item the canvas has to scroll to. A new object scrolls again. */
	const [revealed, setRevealed] = useState<{ key?: string }>();
	const { opened, openDataset } = useOpenDataset(form);
	/** Key of the component whose caption is being typed on the canvas. */
	const [writing, setWriting] = useState<string>();
	/** Component key of the Grid that a Dataset was dropped on, and the Dataset ID. */
	const [dropped, setDropped] = useState<{ grid: string; dataset: string }>();
	/** Where the component menu is open. */
	const [menu, setMenu] = useState<{ x: number; y: number }>();
	/** Component key of the Grid whose cells are open as a table. */
	const [cellsEditor, setCellsEditor] = useState<string>();
	/** Component key of the Grid that is open in the Grid Contents Editor. */
	const [contentsEditor, setContentsEditor] = useState<string>();

	const selection = form ? stored.map(key => findItem(form.items, key)).filter((item): item is Component => !!item) : [];

	function select(keys: string[]) {
		setWriting(undefined);
		setSelected(keys);
	}

	function apply(edits: TextEditPlan[], join = false) {
		const ok = sourceEditor.current?.editDesign(xml, edits, join) ?? false;
		if (!ok) {
			notify('문서가 변경되었습니다. 최신 화면에서 다시 시도해 주세요.', true);
		}
		return ok;
	}

	function change(item: Component, values: Record<string, string | undefined>) {
		return apply(planAttributes(xml, indices(item.element), item.element.tagName, values));
	}

	/** Sets the same attributes on every selected component in one Undo step. */
	function changeAll(values: Record<string, string | undefined>) {
		return apply(selection.flatMap(({ element }) => planAttributes(xml, indices(element), element.tagName, values)));
	}

	/** Changes the Form itself. Its size can be written on the Form, on the Layout, or on both. */
	function changeForm(values: Record<string, string | undefined>) {
		if (!form) {
			return false;
		}
		const layout = form.element.querySelector(':scope > Layouts > Layout');
		const sizes = Object.entries(values).filter(([name]) => ['width', 'height'].includes(name) && layout?.hasAttribute(name));
		const own = Object.entries(values).filter(([name]) => form.element.hasAttribute(name) || !sizes.some(([size]) => size === name));
		return apply([
			...planAttributes(xml, indices(form.element), 'Form', Object.fromEntries(own)),
			...layout && sizes.length ? planAttributes(xml, indices(layout), 'Layout', Object.fromEntries(sizes)) : [],
		]);
	}

	/** Selects a component from outside the canvas and opens the Tab pages around it. */
	function reveal(item?: Component) {
		setTool(undefined);
		select(item ? [item.key] : []);
		setGridCells([]);
		if (item) {
			const keys = [...ancestorKeys(item.key), item.key];
			setPages({ ...pages, ...Object.fromEntries(keys.slice(1).map((key, index) => [keys[index], key])) });
		}
		setRevealed({ key: item?.key });
	}

	/** Opens the component menu, for the selection when it includes the item. `cells` keeps the selected Grid cells. */
	function openMenu(event: { preventDefault: () => void; clientX: number; clientY: number }, item?: Component, cells = false) {
		event.preventDefault();
		if (!cells) {
			setGridCells([]);
		}
		if (!item || !stored.includes(item.key)) {
			select(item ? [item.key] : []);
		}
		setMenu({ x: event.clientX, y: event.clientY });
	}

	function objectForTag(tag: string) {
		return meta?.objects[gridControls[tag] ? 'nexacro.' + gridControls[tag] : meta.byShortName[tag] ?? 'nexacro.' + tag];
	}

	function objectFor(element: Element) {
		return objectForTag(element.tagName);
	}

	return {
		xml, form, datasets, globals: globals ?? [],
		selection,
		// Undo or an outside change can remove a selected component.
		selected: selection.map(item => item.key),
		active: selection[0] as Component | undefined,
		select, reveal, revealed,
		tool, setTool, pages, setPages, opened, openDataset, dropped, setDropped, writing, setWriting, menu, setMenu, openMenu,
		gridCells, setGridCells, gridFormats, setGridFormat, cellsEditor, setCellsEditor, contentsEditor, setContentsEditor,
		apply, change, changeAll, changeForm, objectFor, objectForTag,
	};
}

export type DesignModel = ReturnType<typeof useDesignModel>;
