import { acceptCompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, redo } from '@codemirror/commands';
import { bracketMatching, foldGutter, indentOnInput } from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { Compartment, Prec, type Extension } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, scrollPastEnd, ViewPlugin } from '@codemirror/view';
import { editorBase, editorClass, codeVars, themeOf, keepSearchMatchColors } from './themes';
import { useEditorStore } from '../store';
import { useLinkStore } from '../linkStore';
import type { EditorTarget } from '../../core/protocol';
import { format } from './format';
import { git } from './git';
import { indentGuides } from './indentGuides';
import { minimap } from './minimap';
import { searchCount } from './searchCount';

const extraKeys = Prec.high(keymap.of([
	{ key: 'Mod-Alt-l', run: () => window.dispatchEvent(new Event('formatKey')) },
	{ key: 'Mod-Shift-o', run: () => window.dispatchEvent(new Event('gotoSymbol')) },
	{ key: 'Tab', run: acceptCompletion },
	{ key: 'Mod-Shift-z', run: redo, preventDefault: true },
]));

export function baseExtensions(target: EditorTarget): Extension {
	const appearance = new Compartment();
	const theme = () => {
		const { codeTheme, codeThemeDraft } = useEditorStore.getState();
		return { ...codeTheme, ...codeThemeDraft };
	};
	const settings = () => [
		themeOf(theme()),
		useEditorStore.getState().view.minimap ? minimap : [],
		useLinkStore.getState().options.wordWrap ? EditorView.lineWrapping : [],
	];
	return [
		lineNumbers(),
		highlightActiveLineGutter(),
		highlightActiveLine(),
		foldGutter(),
		// Moving a component with the arrow keys is one Undo step.
		history({ joinToEvent: (transaction, adjacent) => adjacent || transaction.isUserEvent('input.type.nudge') }),
		indentOnInput(),
		bracketMatching(),
		highlightSelectionMatches(),
		extraKeys,
		keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
		editorBase,
		drawSelection(), scrollPastEnd(), search({ top: true }), searchCount, indentGuides(),
		EditorView.editorAttributes.compute(['selection'], (s): Record<string, string> => s.selection.main.empty ? {} : { class: 'cm-has-selection' }),
		appearance.of(settings()),
		git(target), format(target),
		ViewPlugin.define(view => {
			const fonts = () => { view.dom.style.fontFeatureSettings = useLinkStore.getState().options.fontFeatures; };
			fonts();
			const paint = () => {
				const host = view.dom.parentElement;
				if (!host) { return; }
				host.className = 'fnx-cm-host ' + editorClass(theme());
				host.style.removeProperty('--code-line');
				host.style.removeProperty('--code-selection');
				for (const [key, value] of Object.entries(codeVars(theme()))) { host.style.setProperty(key, value); }
				keepSearchMatchColors();
			};
			queueMicrotask(paint);
			const update = () => { view.dispatch({ effects: appearance.reconfigure(settings()) }); paint(); };
			const observer = new MutationObserver(update);
			observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
			const stop = useEditorStore.subscribe((s, prev) => { if (s.view.minimap !== prev.view.minimap || s.codeTheme !== prev.codeTheme || s.codeThemeDraft !== prev.codeThemeDraft) { update(); } });
			const options = useLinkStore.subscribe((s, prev) => {
				if (s.options !== prev.options) { fonts(); update(); }
			});
			return { destroy() { observer.disconnect(); stop(); options(); } };
		}),
	];
}
