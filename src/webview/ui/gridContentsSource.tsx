import { useEffect, useEffectEvent, useRef } from 'react';
import { autocompletion } from '@codemirror/autocomplete';
import { xml } from '@codemirror/lang-xml';
import { Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import type { SdkMetaIndex } from '../../core/metainfoTypes';
import { planXfdlFormat } from '../../core/xfdlFormat';
import { gridControls } from '../design/propertyModel';
import { baseExtensions } from '../editor/baseExtensions';
import { createSourceCompletion } from '../editor/sourceCompletion';
import { useEditorStore } from '../store';

/** The draft is not a file, so the host has no Git base or formatter for it. */
const noFile = -1;

/** Offers the attributes of `Cell` or `Band` from their controls, and none of the components of a Form. */
function gridMeta(): SdkMetaIndex | undefined {
	const { meta } = useEditorStore.getState();
	const controls = Object.entries(gridControls).flatMap(([tag, name]) => meta?.objects['nexacro.' + name] ? [[tag, { ...meta.objects['nexacro.' + name], registration: '' }]] : []);
	return meta && { ...meta, objects: Object.fromEntries(controls), byShortName: {} };
}

function formatDraft(view: EditorView) {
	const edits = planXfdlFormat(view.state.doc.toString()) ?? [];
	view.dispatch({ changes: edits.map(({ start, end, text }) => ({ from: start, to: end, insert: text })), userEvent: 'format' });
	return true;
}

/** Source of every format of the draft. The window checks it when the user leaves this tab. */
export function GridContentsSource({ value, error, onChange }: { value: string; error?: string; onChange: (value: string) => void }) {
	const host = useRef<HTMLDivElement>(null);
	const initial = useRef(value);
	const changed = useEffectEvent(onChange);
	useEffect(() => {
		const view = new EditorView({
			parent: host.current!, doc: initial.current,
			extensions: [
				Prec.highest(keymap.of([{ key: 'Mod-Alt-l', run: formatDraft }])),
				baseExtensions(noFile), xml(),
				autocompletion({ activateOnTypingDelay: 0, override: [createSourceCompletion(gridMeta)] }),
				EditorView.updateListener.of(update => {
					if (update.docChanged) {
						changed(update.state.doc.toString());
					}
				}),
			],
		});
		view.focus();
		return () => view.destroy();
	}, []);
	return (
		<div className="gce-source">
			{error && <p className="gce-error" role="alert">{error}</p>}
			<div className="fnx-cm-host code-editor" ref={host} data-testid="grid-contents-source" />
		</div>
	);
}
