import { useState, type PointerEvent } from 'react';
import { snapBox, unionOf, type Guide } from '../../core/arrange';
import type { Rect } from '../../core/layout';
import { resize, type Component } from './components';
import type { Design } from './designContext';
import { boundsOf, siblingsOf } from './formModel';
import { containerAt, parentKey, type ContainerTarget } from './reparent';

const reach = 5;

interface Drag {
	item: Component;
	/** Compass direction of the resize handle, or empty while moving. */
	handle: string;
	x: number;
	y: number;
	dx: number;
	dy: number;
	guides: Guide[];
	dropContainer?: ContainerTarget;
}

/** Moves and resizes the selection with the pointer. The document changes once, on release. */
export function useCanvasDrag(design: Design, zoom: number) {
	const { form, selection, active } = design;
	const [drag, setDrag] = useState<Drag>();
	// The document or the selection can change under the pointer.
	const current = drag && drag.item === active ? drag : undefined;

	const targets = ({ handle, dx, dy }: Drag) => new Map(selection.map(item => [item, resize(item.rect, handle, dx, dy)]));

	function snap(next: Drag): Drag {
		if (!form) {
			return next;
		}
		const chosen = new Set(selection);
		const boxes = selection.map(item => boundsOf(form.items, item.key)!);
		const group = unionOf(boxes);
		const { left, top } = boxes[0];
		// Neighbours are measured from the Layout that holds the selection.
		const origin = { x: left - selection[0].rect.x, y: top - selection[0].rect.y };
		const { width, height } = selection[0].parent;
		const neighbours = [
			{ left: origin.x, top: origin.y, right: origin.x + width, bottom: origin.y + height },
			...siblingsOf(form, selection[0].key).filter(item => !chosen.has(item) && item.attrs.visible !== 'false')
				.map(({ rect }) => ({ left: origin.x + rect.x, top: origin.y + rect.y, right: origin.x + rect.x + rect.width, bottom: origin.y + rect.y + rect.height })),
		];
		const { handle, dx, dy } = next;
		const box = handle ? {
			left: group.left + (handle.includes('w') ? dx : 0), right: group.right + (handle.includes('e') ? dx : 0),
			top: group.top + (handle.includes('n') ? dy : 0), bottom: group.bottom + (handle.includes('s') ? dy : 0),
		} : { left: group.left + dx, right: group.right + dx, top: group.top + dy, bottom: group.bottom + dy };
		const pulled = snapBox(box, neighbours, handle, reach * 100 / zoom);
		return { ...next, dx: dx + pulled.dx, dy: dy + pulled.dy, guides: pulled.guides };
	}

	function begin(event: PointerEvent<HTMLElement>, item: Component, handle = '') {
		event.currentTarget.setPointerCapture(event.pointerId);
		setDrag({ item, handle, x: event.clientX, y: event.clientY, dx: 0, dy: 0, guides: [] });
	}

	/** Ctrl moves without snapping, Shift keeps to one axis. */
	function follow(event: PointerEvent<HTMLElement>) {
		if (!current || !event.isPrimary) {
			return;
		}
		let dx = Math.round((event.clientX - current.x) * 100 / zoom);
		let dy = Math.round((event.clientY - current.y) * 100 / zoom);
		if (event.shiftKey && !current.handle) {
			[dx, dy] = Math.abs(dx) >= Math.abs(dy) ? [dx, 0] : [0, dy];
		}
		let dropContainer: ContainerTarget | undefined;
		if (form && !current.handle && (dx || dy)) {
			const box = event.currentTarget.getBoundingClientRect();
			const target = containerAt(form, (event.clientX - box.left) * 100 / zoom, (event.clientY - box.top) * 100 / zoom,
				selection, design.selected, design.pages);
			if (target.key !== parentKey(current.item.key)) {
				dropContainer = target;
			}
		}
		const next = { ...current, dx, dy, guides: [], dropContainer };
		// A click must not move a component that is almost aligned.
		return (dx || dy) && !dropContainer && !event.ctrlKey && !event.metaKey ? snap(next) : next;
	}

	function move(event: PointerEvent<HTMLElement>) {
		const next = follow(event);
		if (next) {
			setDrag(next);
		}
	}

	function end(event: PointerEvent<HTMLElement>) {
		const next = follow(event);
		setDrag(undefined);
		if (next?.dropContainer) {
			design.reparent(selection, next.dropContainer, next);
		} else if (next && (next.dx || next.dy)) {
			design.moveTo(targets(next));
		} else if (next && selection.length > 1) {
			// A click without a drag picks one component out of the group.
			design.select([next.item.key]);
		}
	}

	return {
		dragging: Boolean(current),
		moving: Boolean(current && !current.handle && (current.dx || current.dy)),
		dropContainer: current?.dropContainer,
		handle: current?.handle,
		guides: current?.guides ?? [],
		preview: current && new Map([...targets(current)].map(([item, rect]): [string, Rect] => [item.key, rect])),
		begin, move, end, cancel: () => setDrag(undefined),
	};
}
