// From ForWebsquare5 v1.32.4 (src/webview/editor/jumps.ts).
// 같은 편집기 안에서 정의로 이동한 자리를 마우스 뒤로·앞으로 기록에 알린다. 기록은 ui/tabHistory.ts가 갖고, 편집기는 자리를 되돌리는 함수만 준다
import type { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

type Restore = () => void;
let listener: ((from: Restore, to: Restore) => void) | undefined;

/** 기록하는 쪽이 하나 등록한다. 해제 함수를 돌려준다 */
export function onJump(fn: (from: Restore, to: Restore) => void): () => void {
	listener = fn;
	return () => {
		if (listener === fn) {
			listener = undefined;
		}
	};
}

/** 편집기 안에서 from 자리 → to 자리로 옮겼다 */
export const jumped = (from: Restore, to: Restore) => listener?.(from, to);

/** 선택을 가운데 보이게 한다. 숨은 편집기는 스크롤 위치를 잴 수 없어 탭이 보일 때까지 몇 프레임 기다린다 */
export function showSelection(view: EditorView, selection: EditorSelection, tries = 30): void {
	if (!view.dom.offsetParent) {
		if (tries > 0) {
			requestAnimationFrame(() => showSelection(view, selection, tries - 1));
		}
		return;
	}
	const { length } = view.state.doc;
	const { anchor, to } = selection.main;
	view.dispatch({ selection: to <= length ? selection : undefined, effects: EditorView.scrollIntoView(Math.min(anchor, length), { y: 'center' }) });
	view.focus();
}
