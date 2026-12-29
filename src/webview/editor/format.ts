import { isolateHistory } from '@codemirror/commands';
import { type EditorView, ViewPlugin } from '@codemirror/view';
import type { EditorTarget, ToWebview } from '../../core/protocol';
import { planMinimalReplace } from '../../core/xfdl';
import { planXfdlFormat } from '../../core/xfdlFormat';
import { notify } from '../store';
import { post } from '../host';

let serial = 0;

function formatSource(view: EditorView) {
	const edits = planXfdlFormat(view.state.doc.toString());
	if (!edits) { return notify('짝이 맞지 않는 태그가 있어 포맷하지 않았습니다.', true); }
	if (edits.length) {
		view.dispatch({ changes: edits.map(edit => ({ from: edit.start, to: edit.end, insert: edit.text })), annotations: isolateHistory.of('full'), userEvent: 'format' });
	}
}

export function format(target: EditorTarget) {
	return ViewPlugin.define(view => {
		let pending: { id: number; doc: typeof view.state.doc } | undefined;
		const run = () => {
			if (!view.dom.getClientRects().length) { return; }
			if (view.state.readOnly) { return notify('읽기 전용 문서입니다.'); }
			if (target === 'source') { return formatSource(view); }
			pending = { id: ++serial, doc: view.state.doc };
			post({ type: 'format', target, id: pending.id, text: pending.doc.toString() });
		};
		const receive = ({ data }: MessageEvent<ToWebview>) => {
			if (data?.type === 'formatKey') { run(); }
			if (data?.type !== 'formatted' || !pending || data.id !== pending.id) { return; }
			const { doc } = pending;
			pending = undefined;
			if (view.state.doc !== doc || view.state.readOnly) { return notify('문서가 바뀌어 포맷을 취소했습니다.'); }
			if (data.text === undefined) { return notify(data.error ?? '포맷하지 못했습니다.', true); }
			const edit = planMinimalReplace(doc.toString(), data.text);
			if (edit) {
				view.dispatch({ changes: { from: edit.start, to: edit.end, insert: edit.text }, annotations: isolateHistory.of('full'), userEvent: 'format' });
			}
		};
		window.addEventListener('formatKey', run);
		window.addEventListener('message', receive);
		return { destroy() {
			window.removeEventListener('formatKey', run);
			window.removeEventListener('message', receive);
		} };
	});
}
