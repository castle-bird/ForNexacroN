import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react';

const zoomLevels = [25, 50, 75, 100, 125, 150, 200, 300, 400];

/** Ctrl+wheel zooms around the pointer. The middle button or Space+drag moves the canvas. */
export function useCanvasView(scroller: RefObject<HTMLDivElement | null>, ready: boolean) {
	const [zoom, setZoom] = useState(100);
	const anchor = useRef<{ x: number; y: number; from: number }>(undefined);

	useLayoutEffect(() => {
		const { current: view } = scroller;
		const point = anchor.current;
		anchor.current = undefined;
		if (view && point) {
			// Only the form scales. The padding around it does not.
			const { paddingLeft, paddingTop } = getComputedStyle(view);
			const move = (scroll: number, cursor: number, padding: number) =>
				(scroll + cursor - padding) * zoom / point.from + padding - cursor;
			view.scrollLeft = move(view.scrollLeft, point.x, parseFloat(paddingLeft));
			view.scrollTop = move(view.scrollTop, point.y, parseFloat(paddingTop));
		}
	}, [zoom, scroller]);

	/** Zooms around a point of the view, or around its center. */
	function zoomTo(next: number, at?: { x: number; y: number }) {
		const { current: view } = scroller;
		if (view && next !== zoom) {
			const box = view.getBoundingClientRect();
			anchor.current = { x: at ? at.x - box.left : box.width / 2, y: at ? at.y - box.top : box.height / 2, from: zoom };
			setZoom(next);
		}
	}

	function zoomStep(closer: boolean, at?: { x: number; y: number }) {
		zoomTo((closer ? zoomLevels.find(level => level > zoom) : zoomLevels.filter(level => level < zoom).at(-1)) ?? zoom, at);
	}

	const onWheel = useEffectEvent((event: WheelEvent) => {
		if (event.ctrlKey && event.deltaY) {
			event.preventDefault();
			zoomStep(event.deltaY < 0, { x: event.clientX, y: event.clientY });
		}
	});

	useEffect(() => {
		const { current: view } = scroller;
		if (!view) {
			return;
		}
		const abort = new AbortController();
		const { signal } = abort;
		let space = false;
		let hovered = false;
		let last: { x: number; y: number } | undefined;
		const show = () => view.setAttribute('data-pan', last ? 'active' : space ? 'ready' : '');
		view.addEventListener('wheel', event => onWheel(event), { passive: false, signal });
		view.addEventListener('pointerenter', () => {
			hovered = true;
		}, { signal });
		view.addEventListener('pointerleave', () => {
			hovered = false;
		}, { signal });
		// Capture before a component starts its own drag.
		view.addEventListener('pointerdown', event => {
			if (event.button !== 1 && !(event.button === 0 && space)) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			last = { x: event.clientX, y: event.clientY };
			view.setPointerCapture(event.pointerId);
			show();
		}, { capture: true, signal });
		view.addEventListener('pointermove', event => {
			if (last) {
				view.scrollLeft -= event.clientX - last.x;
				view.scrollTop -= event.clientY - last.y;
				last = { x: event.clientX, y: event.clientY };
			}
		}, { signal });
		view.addEventListener('lostpointercapture', event => {
			if (event.target === view) {
				last = undefined;
				show();
			}
		}, { signal });
		window.addEventListener('keydown', event => {
			const target = event.composedPath()[0];
			const control = target instanceof Element && (target.closest('input, select, textarea, dialog, summary, [role="tab"]')
				|| target.matches('button:focus-visible'));
			if (event.code === 'Space' && hovered && !control && !event.ctrlKey && !event.metaKey && !event.altKey) {
				// A focused component would treat Space as a click.
				event.preventDefault();
				event.stopPropagation();
				space = true;
				show();
			}
		}, { capture: true, signal });
		const release = () => {
			space = false;
			show();
		};
		window.addEventListener('keyup', event => event.code === 'Space' && release(), { signal });
		window.addEventListener('blur', release, { signal });
		return () => abort.abort();
	}, [scroller, ready]);

	/** Largest whole percentage up to 100 that shows the full width. */
	function fitWidth(width: number) {
		const { current: view } = scroller;
		if (view) {
			const { paddingLeft, paddingRight } = getComputedStyle(view);
			const room = view.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
			zoomTo(Math.min(100, Math.max(zoomLevels[0], Math.floor(room * 100 / width))));
		}
	}

	return { zoom, zoomTo, zoomStep, fitWidth };
}
