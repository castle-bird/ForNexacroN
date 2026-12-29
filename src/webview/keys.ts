// From ForWebsquare5 2d25d28 (src/webview/keys.ts).
/** Ctrl(macOS는 Cmd)+key 단축키인지. Alt가 같이 눌렸으면 아니다(Shift는 상관없음: Ctrl+Shift+Z도 z) */
export const isModKey = (e: KeyboardEvent, key: string) => (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === key;
export const isUndoRedo = (e: KeyboardEvent) => isModKey(e, 'z') || isModKey(e, 'y');

/** 마지막으로 누른 자리(pointerdown 경로, Shadow DOM 안까지). 메뉴는 고르면 사라지므로 그 전에 누른 자리를 남긴다 */
let pressed: EventTarget[] = [];
window.addEventListener('pointerdown', event => {
	const path = event.composedPath();
	if (!matches(path, '.context-menu')) {
		pressed = path;
	}
}, true);

const matches = (path: EventTarget[], selector: string) => path.some(node => node instanceof Element && node.isConnected && node.matches(selector));

/** Whether a key is meant for a part of the window: the one with the focus, or the one pressed last when nothing has the focus. */
export function keyIn(event: KeyboardEvent, selector: string) {
	const path = event.composedPath();
	return matches(path[0] === document.body ? pressed : path, selector);
}
