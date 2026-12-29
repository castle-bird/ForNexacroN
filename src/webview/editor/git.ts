import { ViewPlugin } from '@codemirror/view';
import type { EditorTarget, ToWebview } from '../../core/protocol';
import { post } from '../host';
import { useEditorStore } from '../store';
import { blame, blameEffect } from './blame';
import { baseEffect, gitChanges } from './changes';

let sequence = 0;

export function git(target: EditorTarget) {
	return [gitChanges, blame, ViewPlugin.define(view => {
		let timer: number, refresh: number, id: number;
		const schedule = () => {
			clearTimeout(timer);
			id = ++sequence;
			if (useEditorStore.getState().view.codeBlame) {
				timer = window.setTimeout(() => post({ type: 'gitBlame', target, id }), 1000);
			}
		};
		const reload = () => {
			clearTimeout(refresh);
			refresh = window.setTimeout(() => post({ type: 'gitBase', target }), 200);
			schedule();
		};
		const message = ({ data }: MessageEvent<ToWebview>) => {
			if (data?.type === 'gitRefresh') { reload(); }
			if (data?.type === 'gitBase' && data.target === target) {
				view.dispatch({ effects: baseEffect(data.text) });
			}
			if (data?.type === 'gitBlame' && data.target === target && data.id === id) {
				view.dispatch({ effects: blameEffect(data.blame) });
			}
		};
		window.addEventListener('message', message);
		const stop = useEditorStore.subscribe((s, prev) => {
			if (s.view.codeBlame !== prev.view.codeBlame) {
				view.dispatch({ effects: blameEffect(undefined) });
				schedule();
			}
		});
		reload();
		return {
			update(u) { if (u.docChanged) { schedule(); } },
			destroy() {
				clearTimeout(timer);
				clearTimeout(refresh);
				stop();
				window.removeEventListener('message', message);
			},
		};
	})];
}
