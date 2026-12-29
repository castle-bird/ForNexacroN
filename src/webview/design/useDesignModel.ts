import { useDeferredValue, useMemo, useState } from 'react';
import { planAttributes } from '../../core/designEdit';
import type { TextEditPlan } from '../../core/xfdl';
import { sourceEditor } from '../editor/handles';
import { currentText, notify, useEditorStore } from '../store';
import { indices, type Component } from './components';
import { datasetsOf } from './datasetTools';
import { findItem, parseForm } from './formModel';

/** The parsed form, the selection, and the single entry point for editing the source. */
export function useDesignModel() {
	const text = useEditorStore(currentText) ?? '';
	const visible = useEditorStore(state => state.activeTab === 'design');
	const meta = useEditorStore(state => state.meta);
	const project = useEditorStore(state => state.project);
	const stored = useEditorStore(state => state.selected);
	const select = useEditorStore(state => state.setSelected);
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
	/** Index of the Dataset that is open in the editor. */
	const [editing, setEditing] = useState<number>();
	/** Key of the component whose caption is being typed on the canvas. */
	const [writing, setWriting] = useState<string>();
	/** Where the component menu is open. */
	const [menu, setMenu] = useState<{ x: number; y: number }>();

	const selection = form ? stored.map(key => findItem(form.items, key)).filter((item): item is Component => !!item) : [];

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

	/** Selects a component from outside the canvas and opens the Tab pages around it. */
	function reveal(item?: Component) {
		setTool(undefined);
		select(item ? [item.key] : []);
		const keys = item?.key.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/')) ?? [];
		setPages({ ...pages, ...Object.fromEntries(keys.slice(1).map((key, index) => [keys[index], key])) });
		setRevealed({ key: item?.key });
	}

	/** Opens the component menu, for the selection when it includes the item. */
	function openMenu(event: { preventDefault: () => void; clientX: number; clientY: number }, item?: Component) {
		event.preventDefault();
		if (!item || !stored.includes(item.key)) {
			select(item ? [item.key] : []);
		}
		setMenu({ x: event.clientX, y: event.clientY });
	}

	function objectFor(element: Element) {
		return meta?.objects[meta.byShortName[element.tagName] ?? 'nexacro.' + element.tagName];
	}

	return {
		xml, form, datasets, globals: globals ?? [],
		selection,
		// Undo or an outside change can remove a selected component.
		selected: selection.map(item => item.key),
		active: selection[0] as Component | undefined,
		select, reveal, revealed,
		tool, setTool, pages, setPages, editing, setEditing, writing, setWriting, menu, setMenu, openMenu,
		apply, change, objectFor,
	};
}

export type DesignModel = ReturnType<typeof useDesignModel>;
