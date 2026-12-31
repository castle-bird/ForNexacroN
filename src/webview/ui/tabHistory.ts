// From ForWebsquare5 v1.32.4 (src/webview/ui/tabHistory.ts).
import { useEffect, useRef } from 'react';
import { onJump } from '../editor/jumps';
import { post } from '../host';

/** `restore` goes back to a place inside the editor of the tab. */
interface Place { tab: string; restore?: () => void }

/**
 * Mouse back and forward buttons walk through the tabs seen in this editor and the jumps inside a code editor.
 * Past the ends VS Code moves through its own history. `shown` is undefined until the screen has loaded.
 */
export function useTabHistory(shown: string | undefined, show: (id: string) => void, exists: (id: string) => boolean) {
	const back = useRef<Place[]>([]);
	const forward = useRef<Place[]>([]);
	const here = useRef<Place>(undefined);
	useEffect(() => {
		// After a move `here` already is the shown tab.
		if (!shown || here.current?.tab === shown) {
			return;
		}
		if (here.current) {
			back.current.push(here.current);
		}
		forward.current = [];
		here.current = { tab: shown };
	}, [shown]);
	useEffect(() => onJump((from, to) => {
		if (here.current) {
			const { tab } = here.current;
			back.current.push({ tab, restore: from });
			forward.current = [];
			here.current = { tab, restore: to };
		}
	}), []);
	const navigate = useRef<(isBack: boolean) => void>(undefined);
	navigate.current = isBack => {
		const from = isBack ? back.current : forward.current;
		let place = from.pop();
		while (place && ((place.tab === here.current?.tab && !place.restore) || !exists(place.tab))) {
			place = from.pop();
		}
		if (!place || !here.current) {
			post({ type: 'navigate', back: isBack });
			return;
		}
		(isBack ? forward : back).current.push(here.current);
		here.current = place;
		show(place.tab);
		place.restore?.();
	};
	useEffect(() => {
		let pressed: number | undefined;
		const clear = () => {
			pressed = undefined;
		};
		// Without preventDefault the webview itself would go back.
		const onMouse = (event: MouseEvent) => {
			if (event.button !== 3 && event.button !== 4) {
				return;
			}
			event.preventDefault();
			if (event.type === 'mousedown') {
				pressed = event.button;
				return;
			}
			// A release without a press belongs to a click that began outside, where VS Code already navigated.
			const click = pressed === event.button;
			clear();
			if (click) {
				navigate.current?.(event.button === 3);
			}
		};
		window.addEventListener('mousedown', onMouse, true);
		window.addEventListener('mouseup', onMouse, true);
		window.addEventListener('blur', clear);
		return () => {
			window.removeEventListener('mousedown', onMouse, true);
			window.removeEventListener('mouseup', onMouse, true);
			window.removeEventListener('blur', clear);
		};
	}, []);
}
