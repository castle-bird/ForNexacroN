import { useEffect, useEffectEvent } from 'react';
import { sourceEditor } from '../editor/handles';
import { lastPressedIn } from '../keys';
import { notify, useEditorStore } from '../store';
import type { Design } from './designContext';

const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };

/** Component shortcuts for the canvas and the right panel. Editors and inputs keep their own keys. */
export function useDesignShortcuts(design: Design) {
	/** Runs the shortcut and tells whether the key was used. */
	function run(event: KeyboardEvent, key: string, target: Element): boolean {
		const { active, form, editing } = design;
		const objects = target.closest('.fnx-objects');
		// The Objects tree shows the tag of its own row.
		if (key === 'f12' && editing === undefined && !objects) {
			design.openSource(active?.element);
			return Boolean(form);
		}
		const mod = event.ctrlKey || event.metaKey;
		if (mod && (key === 'z' || key === 'y')) {
			sourceEditor.current?.historyStep(event.shiftKey || key === 'y');
			return true;
		}
		// Component shortcuts must not reach the canvas behind the Dataset editor or list.
		if (editing !== undefined || objects) {
			return false;
		}
		// The tree uses the same keys to move between its rows.
		const canvas = lastPressedIn('.fnx-design-scroll') && useEditorStore.getState().activeTab === 'design';
		if (!mod && canvas && active) {
			if (key in arrows) {
				const step = event.shiftKey ? 10 : 1;
				design.nudge(arrows[key][0] * step, arrows[key][1] * step);
				return true;
			}
			if (key === 'f2') {
				design.selectParent();
				return true;
			}
			if (key === 'enter') {
				return design.writeCaption();
			}
		}
		const command = key === 'delete' ? design.remove
			: mod ? { a: design.selectAll, c: design.copy, x: design.cut, v: design.paste }[key] : undefined;
		if (!command) {
			return false;
		}
		if (!event.repeat) {
			design.setTool(undefined);
			command();
		}
		return true;
	}

	const onKey = useEffectEvent((event: KeyboardEvent) => {
		// The canvas is a shadow root, which hides its inputs from event.target.
		const [target] = event.composedPath();
		if (event.altKey || !(target instanceof Element) || target.closest('input, select, textarea, .cm-editor, .context-menu')) {
			return;
		}
		if (useEditorStore.getState().activeTab !== 'design' && !lastPressedIn('.right-panel') && design.editing === undefined) {
			return;
		}
		const key = event.key.toLowerCase();
		if (key === 'escape') {
			design.setTool(undefined);
			notify('');
		} else if (run(event, key, target)) {
			event.preventDefault();
			event.stopPropagation();
		}
	});

	useEffect(() => {
		const listener = (event: KeyboardEvent) => onKey(event);
		window.addEventListener('keydown', listener, true);
		return () => window.removeEventListener('keydown', listener, true);
	}, []);
}
