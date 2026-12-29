import { useEditorStore } from '../store';
import type { Component } from './components';
import { findItem } from './formModel';
import { planGridBind, type GridBindMode } from './gridBinding';
import type { DesignModel } from './useDesignModel';

/** Connecting a Dataset that was dropped on a Grid. */
export function gridCommands({ xml, form, datasets, dropped, setDropped, select, apply }: DesignModel) {
	// The document can change while the window is open.
	const grid = findItem(form?.items ?? [], dropped?.grid);
	const dataset = datasets.find(({ id }) => id === dropped?.dataset);

	/** Asks which parts of the Grid to write. */
	function askGridBind(item: Component, id: string) {
		select([item.key]);
		setDropped({ grid: item.key, dataset: id });
	}

	function bindGrid(mode: GridBindMode, summary: boolean) {
		const edits = grid && dataset ? planGridBind(xml, grid.element, dataset, mode, summary) : [];
		if (!edits.length || apply(edits)) {
			setDropped(undefined);
			useEditorStore.setState({ inspectorTab: 'Bind' });
		}
	}

	return { gridDrop: grid && dataset && { grid, dataset }, askGridBind, bindGrid, closeGridBind: () => setDropped(undefined) };
}
