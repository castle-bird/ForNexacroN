import type { Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';

/** F12 and Ctrl+click. `open` returns false when the position has nothing to open. */
export function definitionKeys(open: (text: string, position: number) => boolean): Extension {
	return [
		keymap.of([{ key: 'F12', run: view => open(view.state.doc.toString(), view.state.selection.main.head) }]),
		EditorView.domEventHandlers({
			mousedown(event, view) {
				const position = event.button === 0 && (event.ctrlKey || event.metaKey) ? view.posAtCoords({ x: event.clientX, y: event.clientY }) : null;
				if (position === null || !open(view.state.doc.toString(), position)) {
					return false;
				}
				event.preventDefault();
				return true;
			},
		}),
	];
}
