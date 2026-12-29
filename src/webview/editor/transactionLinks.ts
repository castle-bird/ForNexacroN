import type { Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { analyzeFormCalls } from '../../core/calls';
import type { LinkToExtension } from '../../core/links';
import { useLinkStore } from '../linkStore';

/** transaction 호출의 URL 인자에서 F12·Ctrl+클릭하면 Controller로 이동한다. 다른 자리면 뒤의 처리로 넘긴다 */
export function transactionLinks(post: (msg: LinkToExtension) => void): Extension {
	const open = (view: EditorView, pos: number) => {
		const { transactions } = analyzeFormCalls(view.state.doc.toString(), useLinkStore.getState().transactionWrappers);
		const call = transactions.find(({ urlRange }) => urlRange && pos >= urlRange.from && pos <= urlRange.to);
		if (!call) {
			return false;
		}
		if (call.url) {
			useLinkStore.setState({ notice: undefined });
			post({ type: 'openTransaction', url: call.url, inDatasets: call.inDatasets, outDatasets: call.outDatasets });
		} else {
			useLinkStore.setState({ notice: 'URL이 문자열이 아니어서 Controller를 찾을 수 없습니다. 이어 붙인 주소나 다른 함수에서 받은 값은 지원하지 않습니다.' });
		}
		return true;
	};
	return [
		keymap.of([{ key: 'F12', run: view => open(view, view.state.selection.main.head) }]),
		EditorView.domEventHandlers({
			mousedown(event, view) {
				const pos = event.button === 0 && (event.ctrlKey || event.metaKey) ? view.posAtCoords({ x: event.clientX, y: event.clientY }) : null;
				if (pos === null || !open(view, pos)) {
					return false;
				}
				event.preventDefault();
				return true;
			},
		}),
	];
}
