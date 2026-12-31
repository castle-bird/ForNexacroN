import type { EditorState, Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { definitionHover } from './mapperLinks';

/** F12 and Ctrl+click. `open` returns false when the position has nothing to open. */
export function definitionKeys(
	open: (text: string, position: number) => boolean,
	hasDefinition?: (state: EditorState, position: number) => boolean,
): Extension {
	return [
		EditorView.clickAddsSelectionRange.of(event => event.altKey),
		keymap.of([{ key: 'F12', run: view => open(view.state.doc.toString(), view.state.selection.main.head) }]),
		EditorView.domEventHandlers({
			mousedown(event, view) {
				const position = event.button === 0 && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
					? view.posAtCoords({ x: event.clientX, y: event.clientY }) : null;
				if (position === null || !open(view.state.doc.toString(), position)) {
					return false;
				}
				event.preventDefault();
				return true;
			},
		}),
		...hasDefinition ? [definitionHover({ remote: false, isXml: () => false, hasDefinition })] : [],
	];
}
