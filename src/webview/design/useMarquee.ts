import { useState, type PointerEvent, type RefObject } from 'react';
import type { Bounds } from '../../core/arrange';
import { supportedTypes } from './components';
import type { Design } from './designContext';

/** Dragging from an empty place selects the components it touches. */
export function useMarquee({ form, selected, select }: Design, zoom: number, surface: RefObject<HTMLElement | null>) {
	const [area, setArea] = useState<{ x: number; y: number; toX: number; toY: number; keep: string[] }>();

	function point(event: PointerEvent<HTMLElement>) {
		const box = surface.current!.getBoundingClientRect();
		return { toX: (event.clientX - box.left) * 100 / zoom, toY: (event.clientY - box.top) * 100 / zoom };
	}

	function begin(event: PointerEvent<HTMLElement>) {
		// The scrollbar belongs to the same element.
		const { clientWidth, clientHeight } = event.currentTarget;
		const frame = event.currentTarget.getBoundingClientRect();
		if (!event.isPrimary || event.button !== 0 || event.clientX - frame.left > clientWidth || event.clientY - frame.top > clientHeight) {
			return;
		}
		const keep = event.ctrlKey || event.metaKey || event.shiftKey ? selected : [];
		select(keep);
		const { toX, toY } = point(event);
		event.currentTarget.setPointerCapture(event.pointerId);
		setArea({ x: toX, y: toY, toX, toY, keep });
	}

	const bounds: Bounds | undefined = area && {
		left: Math.min(area.x, area.toX), right: Math.max(area.x, area.toX),
		top: Math.min(area.y, area.toY), bottom: Math.max(area.y, area.toY),
	};

	function move(event: PointerEvent<HTMLElement>) {
		if (!area || !form) {
			return;
		}
		const next = { ...area, ...point(event) };
		setArea(next);
		const [left, right] = [Math.min(next.x, next.toX), Math.max(next.x, next.toX)];
		const [top, bottom] = [Math.min(next.y, next.toY), Math.max(next.y, next.toY)];
		const hits = form.items.filter(({ rect, element, attrs }) => supportedTypes.has(element.tagName) && attrs.visible !== 'false'
			&& rect.x < right && rect.x + rect.width > left && rect.y < bottom && rect.y + rect.height > top).map(item => item.key);
		// Components of another Layout cannot be selected together.
		const keep = area.keep.filter(key => form.items.some(item => item.key === key));
		const keys = [...new Set([...keep, ...hits])];
		if (keys.join() !== selected.join()) {
			select(keys);
		}
	}

	return { bounds, begin, move, end: () => setArea(undefined) };
}
