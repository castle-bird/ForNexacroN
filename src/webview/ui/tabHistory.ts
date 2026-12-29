// From ForWebsquare5 2d25d28 (src/webview/ui/tabHistory.ts). Only tabs are recorded, and the ends do nothing.
import { useEffect, useRef } from 'react';

/** Mouse back and forward buttons walk through the tabs seen in this editor. `shown` is undefined until the screen has loaded. */
export function useTabHistory(shown: string | undefined, show: (id: string) => void, exists: (id: string) => boolean) {
	const back = useRef<string[]>([]);
	const forward = useRef<string[]>([]);
	const here = useRef<string>(undefined);
	useEffect(() => {
		// After a move `here` already is the shown tab.
		if (!shown || here.current === shown) {
			return;
		}
		if (here.current) {
			back.current.push(here.current);
		}
		forward.current = [];
		here.current = shown;
	}, [shown]);
	const navigate = useRef<(isBack: boolean) => void>(undefined);
	navigate.current = isBack => {
		const from = isBack ? back.current : forward.current;
		let tab = from.pop();
		while (tab !== undefined && (tab === here.current || !exists(tab))) {
			tab = from.pop();
		}
		if (tab === undefined || !here.current) {
			return;
		}
		(isBack ? forward : back).current.push(here.current);
		here.current = tab;
		show(tab);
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
