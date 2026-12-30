// Adapted from ForWebsquare5 2d25d28 (src/webview/design/gridPointer.ts).
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { cellsInRect, type GridBand, type GridCellPos } from '../../core/gridModel';
import { edgeSpeed } from '../ui/edgeScroll';
import { capturePointer } from '../ui/pointerCapture';
import type { Component } from './components';
import type { Design } from './designContext';
import { findItem } from './formModel';
import { cellNode, cellPos, samePlace } from './gridCellTools';
import type { ColumnPreview } from './gridRenderer';

/** Screen pixels at the right edge of a cell that resize its column. */
const reach = 5;
/** Screen pixels at the border of a Grid where dragging scrolls it. */
const border = 24;
const minimum = 20;

interface Resize extends ColumnPreview {
	kind: 'resize';
	pointer: number;
	formatId: string;
	x: number;
	start: number;
	/** Number of columns at the start. */
	columns: number;
}

interface Range {
	kind: 'range';
	pointer: number;
	gridKey: string;
	formatId: string;
	band: GridBand;
	anchor: GridCellPos;
	last: GridCellPos;
	scroller: HTMLElement;
	x: number;
	y: number;
	/** Set once the pointer has left the first cell, so that a click near the border does not scroll. */
	moved: boolean;
	frame?: number;
}

function clearGesture(gesture: { current: Resize | Range | undefined }) {
	const { current } = gesture;
	if (current?.kind === 'range' && current.frame !== undefined) {
		cancelAnimationFrame(current.frame);
	}
	gesture.current = undefined;
	return current;
}

/** The visible part of the scrolled area in screen pixels, without its scrollbars. */
function viewOf(scroller: HTMLElement) {
	const { left, top, width } = scroller.getBoundingClientRect();
	const scale = width / scroller.offsetWidth || 1;
	return { left, top, right: left + scroller.clientWidth * scale, bottom: top + scroller.clientHeight * scale };
}

function onScrollbar(event: PointerEvent<HTMLElement>) {
	const { target } = event;
	if (!(target instanceof HTMLElement) || !target.matches('.grid-scroll')) {
		return false;
	}
	const { right, bottom } = viewOf(target);
	return event.clientX >= right || event.clientY >= bottom;
}

const gridKeyOf = (node: Element) => node.closest('[data-component]')?.getAttribute('data-path') ?? '';

/** Dragging inside a Grid: picks a range of cells or resizes a column. The document changes once, on release. */
export function useGridPointer(design: Design, zoom: number, root?: ShadowRoot) {
	const [resizing, setResizing] = useState<ColumnPreview>();
	const [onEdge, setOnEdge] = useState(false);
	const gesture = useRef<Resize | Range>(undefined);
	/** Whether the last two presses were on the cells of a Grid that was already selected. */
	const presses = useRef([false, false]);
	// The document can change while the pointer is held.
	const latest = useRef(design);
	useLayoutEffect(() => {
		latest.current = design;
	});
	useEffect(() => () => {
		clearGesture(gesture);
	}, []);

	/** Ends the drag without a change and tells whether there was one. */
	function cancel() {
		const current = clearGesture(gesture);
		setResizing(undefined);
		return Boolean(current);
	}

	/** Cells are only picked while their Grid is selected alone. */
	const picking = (key: string) => design.selected.length === 1 && design.selected[0] === key;

	/** The cell whose right edge is under the pointer. */
	function edgeAt(event: PointerEvent<HTMLElement>) {
		const node = cellNode(event.target);
		const distance = node ? node.getBoundingClientRect().right - event.clientX : Infinity;
		return node && picking(gridKeyOf(node)) && distance <= reach ? node : undefined;
	}

	function current(key: string, formatId: string) {
		const { form, activeFormatFor } = latest.current;
		const grid = findItem(form?.items ?? [], key);
		const format = grid && activeFormatFor(grid);
		return grid && format?.id === formatId ? { grid, format } : undefined;
	}

	/** Takes the press when it belongs to the cells or to a scrollbar of the Grid. */
	function begin(event: PointerEvent<HTMLElement>, item: Component): boolean {
		presses.current = [presses.current[1], false];
		if (item.element.tagName !== 'Grid') {
			return false;
		}
		if (onScrollbar(event)) {
			if (!design.selected.includes(item.key)) {
				design.select([item.key]);
			}
			return true;
		}
		if (!picking(item.key) || event.ctrlKey || event.metaKey) {
			return false;
		}
		const node = cellNode(event.target);
		const format = node && design.activeFormatFor(item);
		if (!node || !format) {
			design.clearGridCells();
			return false;
		}
		presses.current[1] = true;
		const shared = { pointer: event.pointerId, gridKey: item.key, formatId: format.id, x: event.clientX };
		if (edgeAt(event)) {
			const colIndex = Number(node.dataset.colEnd);
			const start = format.columns[colIndex].size;
			gesture.current = { ...shared, kind: 'resize', colIndex, start, width: start, columns: format.columns.length };
			setResizing({ gridKey: item.key, colIndex, width: start });
			capturePointer(event);
			return true;
		}
		const pos = cellPos(node);
		const chosen = event.shiftKey ? design.selectedGridCells() : undefined;
		const anchor = chosen?.grid.key === item.key && chosen.band === pos.band ? chosen.cells[0] : pos;
		design.selectGridCells(item, format.id, cellsInRect(format, pos.band, anchor, pos));
		gesture.current = {
			...shared, kind: 'range', band: pos.band, anchor, last: pos, scroller: node.closest<HTMLElement>('.grid-scroll')!, y: event.clientY, moved: false,
		};
		capturePointer(event);
		return true;
	}

	/** Selects up to the cell under the pointer, or up to the nearest visible one outside the Grid. */
	function extend(range: Range) {
		const view = viewOf(range.scroller);
		const x = Math.min(Math.max(range.x, view.left + 1), view.right - 2);
		const y = Math.min(Math.max(range.y, view.top + 1), view.bottom - 2);
		range.moved ||= x !== range.x || y !== range.y;
		// The pointer is captured, so the event does not know what is under it.
		const node = cellNode(root?.elementFromPoint(x, y));
		const pos = node && gridKeyOf(node) === range.gridKey ? cellPos(node) : undefined;
		if (!pos || pos.band !== range.band || samePlace(pos, range.last)) {
			return;
		}
		const target = current(range.gridKey, range.formatId);
		if (!target) {
			cancel();
			return;
		}
		range.last = pos;
		range.moved = true;
		latest.current.selectGridCells(target.grid, target.format.id, cellsInRect(target.format, range.band, range.anchor, pos));
	}

	/** Scrolls the Grid while the pointer stays at its border, faster the farther it is. */
	function scroll() {
		const range = gesture.current;
		if (range?.kind !== 'range') {
			return;
		}
		const { scroller, x, y } = range;
		const view = viewOf(scroller);
		const { scrollLeft, scrollTop } = scroller;
		scroller.scrollBy(edgeSpeed(view.left + border - x, x - view.right + border), edgeSpeed(view.top + border - y, y - view.bottom + border));
		if (scroller.scrollLeft === scrollLeft && scroller.scrollTop === scrollTop) {
			range.frame = undefined;
			return;
		}
		extend(range);
		range.frame = requestAnimationFrame(scroll);
	}

	const widthAt = (resize: Resize, x: number) => {
		const change = Math.round((x - resize.x) * 100 / zoom);
		return change ? Math.max(minimum, resize.start + change) : resize.start;
	};

	/** Follows the drag, or shows that an edge can be dragged. Tells whether the move was used. */
	function move(event: PointerEvent<HTMLElement>): boolean {
		const drag = gesture.current;
		if (!drag) {
			setOnEdge(Boolean(edgeAt(event)));
			return false;
		}
		if (event.pointerId !== drag.pointer) {
			return true;
		}
		// The release can be lost, for example outside the window.
		if (!(event.buttons & 1)) {
			cancel();
			return false;
		}
		if (drag.kind === 'resize') {
			setResizing({ gridKey: drag.gridKey, colIndex: drag.colIndex, width: widthAt(drag, event.clientX) });
			return true;
		}
		drag.x = event.clientX;
		drag.y = event.clientY;
		extend(drag);
		if (drag.moved && drag.frame === undefined) {
			scroll();
		}
		return true;
	}

	function end(event: PointerEvent<HTMLElement>) {
		const drag = gesture.current;
		if (!drag || event.pointerId !== drag.pointer) {
			return;
		}
		cancel();
		if (drag.kind !== 'resize') {
			return;
		}
		const width = widthAt(drag, event.clientX);
		const target = current(drag.gridKey, drag.formatId);
		// Another column can have this index by now.
		if (width !== drag.start && target?.format.columns.length === drag.columns && target.format.columns[drag.colIndex].size === drag.start) {
			latest.current.resizeGridColumn(target.grid, drag.formatId, drag.colIndex, width);
		}
	}

	/** Selects the cell under a right click unless it already is. Tells whether the menu is about cells. */
	function pickForMenu(target: EventTarget, item?: Component): boolean {
		const node = cellNode(target);
		const format = node && item && design.activeFormatFor(item);
		// A group of components keeps its own menu.
		if (!format || (design.selected.length > 1 && design.selected.includes(item.key))) {
			return false;
		}
		const pos = cellPos(node);
		if (!design.gridCells.some(ref => ref.gridKey === item.key && ref.formatId === format.id && samePlace(ref, pos))) {
			design.selectGridCells(item, format.id, [pos]);
		}
		return true;
	}

	return {
		resizing, onEdge: Boolean(resizing) || onEdge, begin, move, end, cancel, pickForMenu,
		/** Whether a double click started on cells that could already be picked. */
		doubleOnCell: () => presses.current[0],
	};
}
