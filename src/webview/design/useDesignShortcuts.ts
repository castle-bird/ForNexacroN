import { useEffect, useEffectEvent } from 'react';
import { sourceEditor } from '../editor/handles';
import { lastPressedIn } from '../keys';
import { notify, useEditorStore } from '../store';
import type { Design } from './designContext';

/** Component shortcuts for the canvas and the right panel. Editors and inputs keep their own keys. */
export function useDesignShortcuts(design: Design) {
	const onKey = useEffectEvent((event: KeyboardEvent) => {
		const target = event.target;
		if (event.altKey || !(target instanceof Element) || target.closest('input, select, textarea, .cm-editor, .context-menu')) {
			return;
		}
		if (useEditorStore.getState().activeTab !== 'design' && !lastPressedIn('.right-panel')) {
			return;
		}
		const { active, form, editing } = design;
		const key = event.key.toLowerCase();
		if (key === 'escape') {
			design.setTool(undefined);
			notify('');
			return;
		}
		if (key === 'f12' && form && editing === undefined) {
			event.preventDefault();
			event.stopPropagation();
			design.openSource(active?.element);
			return;
		}
		if (key !== 'delete' && !((event.ctrlKey || event.metaKey) && /^[zyacv]$/.test(key))) {
			return;
		}
		// Component shortcuts must not reach the canvas behind the Dataset editor or list.
		if (key !== 'z' && key !== 'y' && (editing !== undefined || target.closest('.fnx-objects'))) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		if (key === 'z' || key === 'y') {
			sourceEditor.current?.historyStep(event.shiftKey || key === 'y');
			return;
		}
		if (event.repeat) {
			return;
		}
		design.setTool(undefined);
		if (key === 'a') {
			design.selectAll();
		} else if (key === 'c') {
			design.copy();
		} else if (key === 'v') {
			design.paste();
		} else {
			design.remove();
		}
	});

	useEffect(() => {
		const listener = (event: KeyboardEvent) => onKey(event);
		window.addEventListener('keydown', listener, true);
		return () => window.removeEventListener('keydown', listener, true);
	}, []);
}
