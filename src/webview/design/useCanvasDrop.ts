import { useState, type DragEvent, type MouseEvent } from 'react';
import { useEditorStore, type GridCellRef } from '../store';
import { PALETTE_MIME } from '../ui/palette';
import { valueProperty, type Component } from './components';
import type { Design } from './designContext';
import { cellNode, cellPos, refsOf } from './gridCellTools';
import { COLUMN_MIME, DATASET_MIME } from './objectTree';

/** Drops on the canvas: a component type from the Palette, and a Dataset or a column from Objects. */
export function useCanvasDrop(design: Design, itemAt: (target: EventTarget, selector: string) => Component | undefined, placeAt: (event: MouseEvent<HTMLDivElement>, type: string) => void) {
	const [over, setOver] = useState<string>();
	const [overCell, setOverCell] = useState<GridCellRef>();

	/** What the dragged row can be connected to under the pointer. */
	function targetOf({ dataTransfer, target }: DragEvent<HTMLDivElement>) {
		const item = itemAt(target, '[data-path]');
		const type = item?.element.tagName ?? '';
		return dataTransfer.types.includes(COLUMN_MIME) && valueProperty(type) || dataTransfer.types.includes(DATASET_MIME) && type === 'Grid' ? item : undefined;
	}

	/** The Grid cell under the pointer. It only takes a column. */
	function cellAt({ dataTransfer, target }: DragEvent<HTMLDivElement>) {
		const node = dataTransfer.types.includes(COLUMN_MIME) ? cellNode(target) : undefined;
		const grid = node && itemAt(node, '[data-component]');
		const format = grid && design.activeFormatFor(grid);
		return grid && format && { grid, ref: refsOf(grid.key, format.id, [cellPos(node)])[0] };
	}

	function onDragOver(event: DragEvent<HTMLDivElement>) {
		const component = event.dataTransfer.types.includes(PALETTE_MIME);
		const item = component ? itemAt(event.target, '[data-container]') : targetOf(event);
		const cell = cellAt(event);
		setOver(item?.key);
		setOverCell(cell?.ref);
		if (component || item || cell) {
			event.preventDefault();
			event.dataTransfer.dropEffect = component ? 'copy' : 'link';
		}
	}

	function onDrop(event: DragEvent<HTMLDivElement>) {
		setOver(undefined);
		setOverCell(undefined);
		const { dataTransfer } = event;
		const type = dataTransfer.getData(PALETTE_MIME);
		const item = targetOf(event);
		const cell = cellAt(event);
		if (cell) {
			event.preventDefault();
			const [id, column] = JSON.parse(dataTransfer.getData(COLUMN_MIME)) as [string, string];
			if (design.bindGridCell(cell.grid, cell.ref.formatId, cell.ref, id, column)) {
				useEditorStore.setState({ inspectorTab: 'Property' });
			}
			return;
		}
		if (!type && !item) {
			return;
		}
		event.preventDefault();
		if (type) {
			placeAt(event, type);
		} else if (item && dataTransfer.types.includes(DATASET_MIME)) {
			design.askGridBind(item, dataTransfer.getData(DATASET_MIME));
		} else if (item) {
			const [id, column] = JSON.parse(dataTransfer.getData(COLUMN_MIME)) as [string, string];
			if (design.bindColumn(item, id, column)) {
				useEditorStore.setState({ inspectorTab: 'Bind' });
			}
		}
	}

	function onDragLeave(event: DragEvent<HTMLDivElement>) {
		if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
			setOver(undefined);
			setOverCell(undefined);
		}
	}

	return { over, overCell, handlers: { onDragOver, onDragLeave, onDrop } };
}
