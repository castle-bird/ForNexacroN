import { useEffect, useEffectEvent } from 'react';
import { sourceEditor } from '../editor/handles';
import { keyIn } from '../keys';
import { notify, useEditorStore } from '../store';
import type { Design } from './designContext';

const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };

/** Component shortcuts of the canvas and the Outline. Editors, inputs and windows keep their own keys. */
export function useDesignShortcuts(design: Design) {
	/** Runs the shortcut and tells whether the key was used. */
	function run(event: KeyboardEvent, key: string): boolean {
		const { active, form } = design;
		const window = keyIn(event, 'dialog');
		const mod = event.ctrlKey || event.metaKey;
		if (mod && (key === 'z' || key === 'y')) {
			// The Dataset window edits the same document.
			if (window && !keyIn(event, '.dataset-editor')) {
				return false;
			}
			sourceEditor.current?.historyStep(event.shiftKey || key === 'y');
			return true;
		}
		// The Objects tree shows the tag of its own row.
		if (window || keyIn(event, '.fnx-objects')) {
			return false;
		}
		if (key === 'f12') {
			design.openSelectedSource();
			return Boolean(form);
		}
		// With cells selected these keys must not move, cut or delete the whole Grid.
		if (design.gridCells.length && (key === 'delete' || (mod && key === 'x' && !String(getSelection())) || (!mod && key in arrows && keyIn(event, '.fnx-design-scroll')))) {
			return true;
		}
		// The trees use the same keys to move between their rows.
		if (!mod && active && keyIn(event, '.fnx-design-scroll')) {
			if (key in arrows) {
				const step = event.shiftKey ? 10 : 1;
				design.nudge(arrows[key][0] * step, arrows[key][1] * step);
				return true;
			}
			if (key === 'f2') {
				// The parent of a cell is its Grid.
				(design.gridCells.length ? design.clearGridCells : design.selectParent)();
				return true;
			}
			if (key === 'enter') {
				return design.writeCaption();
			}
		}
		// Elsewhere these keys belong to a value or to selected text.
		if (!keyIn(event, '.fnx-design, .fnx-outline') || (mod && 'cx'.includes(key) && !keyIn(event, '.fnx-outline') && String(getSelection()))) {
			return false;
		}
		const command = key === 'delete' ? design.remove
			: mod ? { a: design.selectAll, c: design.copy, d: design.duplicate, x: design.cut, v: () => design.paste() }[key] : undefined;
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
		if (event.altKey || !(target instanceof Element) || target.closest('input, select, textarea, .cm-editor, .context-menu, .overlap-picker')) {
			return;
		}
		if (useEditorStore.getState().activeTab !== 'design' && !keyIn(event, '.right-panel, .dataset-editor')) {
			return;
		}
		const key = event.key.toLowerCase();
		if (key === 'escape') {
			if (!design.tool && design.gridCells.length && keyIn(event, '.fnx-design')) {
				design.clearGridCells();
			}
			design.setTool(undefined);
			notify('');
		} else if (run(event, key)) {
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
