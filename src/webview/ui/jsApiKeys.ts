// From ForWebsquare5 2d25d28 (src/webview/ui/jsApiPane.tsx).
import type { KeyboardEvent } from 'react';
import type { JsApiView } from './jsApiView';

/** ↑↓ Home End move between rows. → opens a group or enters it. ← closes a card or a group, or goes to the group. */
export function moveInTree(event: KeyboardEvent<HTMLElement>, view: JsApiView) {
	const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-nav]')];
	const at = rows.indexOf(document.activeElement as HTMLElement);
	if (at < 0) {
		return;
	}
	const { group, id } = rows[at].dataset;
	const go = (index: number) => rows[Math.max(0, Math.min(rows.length - 1, index))].focus();
	const right = () => {
		if (group !== undefined && view.isOpen(group)) {
			go(at + 1);
		} else if (group !== undefined) {
			view.toggle(group);
		}
	};
	const left = () => {
		if (group !== undefined) {
			if (view.isOpen(group)) {
				view.toggle(group);
			}
		} else if (id === view.selected) {
			view.setSelected(undefined);
		} else {
			rows.slice(0, at).reverse().find(row => row.dataset.group !== undefined)?.focus();
		}
	};
	const actions: Record<string, () => void> = {
		ArrowDown: () => go(at + 1), ArrowUp: () => go(at - 1), Home: () => go(0), End: () => go(rows.length - 1), ArrowRight: right, ArrowLeft: left,
	};
	if (actions[event.key]) {
		event.preventDefault();
		actions[event.key]();
	}
}
