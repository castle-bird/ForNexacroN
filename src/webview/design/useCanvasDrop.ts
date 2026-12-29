import { useState, type DragEvent, type MouseEvent } from 'react';
import { useEditorStore } from '../store';
import { PALETTE_MIME } from '../ui/palette';
import { valueProperty, type Component } from './components';
import type { Design } from './designContext';
import { COLUMN_MIME, DATASET_MIME } from './objectTree';

/** Drops on the canvas: a component type from the Palette, and a Dataset or a column from Objects. */
export function useCanvasDrop(design: Design, itemAt: (target: EventTarget, selector: string) => Component | undefined, placeAt: (event: MouseEvent<HTMLDivElement>, type: string) => void) {
	const [over, setOver] = useState<string>();

	/** What the dragged row can be connected to under the pointer. */
	function targetOf({ dataTransfer, target }: DragEvent<HTMLDivElement>) {
		const item = itemAt(target, '[data-path]');
		const type = item?.element.tagName ?? '';
		return dataTransfer.types.includes(COLUMN_MIME) && valueProperty(type) || dataTransfer.types.includes(DATASET_MIME) && type === 'Grid' ? item : undefined;
	}

	function onDragOver(event: DragEvent<HTMLDivElement>) {
		const component = event.dataTransfer.types.includes(PALETTE_MIME);
		const item = component ? itemAt(event.target, '[data-container]') : targetOf(event);
		setOver(item?.key);
		if (component || item) {
			event.preventDefault();
			event.dataTransfer.dropEffect = component ? 'copy' : 'link';
		}
	}

	function onDrop(event: DragEvent<HTMLDivElement>) {
		setOver(undefined);
		const { dataTransfer } = event;
		const type = dataTransfer.getData(PALETTE_MIME);
		const item = targetOf(event);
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
		}
	}

	return { over, handlers: { onDragOver, onDragLeave, onDrop } };
}
