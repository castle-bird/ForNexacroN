import { applyPlans, planAttributes } from '../../core/designEdit';
import {
	planAddBand, planAddFormat, planCellDropBind, planColumnResize, planDeleteColumn, planDeleteFormat, planDeleteRow,
	planInsertColumn, planInsertRow, planMoveColumn, planSetFormatId,
} from '../../core/gridEdit';
import { planReplaceFormats } from '../../core/gridFormats';
import { planMergeCells, planUnmergeCells } from '../../core/gridMerge';
import { findCellAt, parseGridModel, resolveFormat, type GridBand, type GridCell, type GridCellPos } from '../../core/gridModel';
import type { TextEditPlan } from '../../core/xfdl';
import { notify, notifyError, useEditorStore } from '../store';
import { indices, type Component } from './components';
import { findItem } from './formModel';
import { planGridBind, type GridBindMode } from './gridBinding';
import { cellStart, coveredPlaces, elementOf, refsOf } from './gridCellTools';
import type { DesignModel } from './useDesignModel';

type Values = Record<string, string | undefined>;

/** Editing a Grid: the Dataset dropped on it, its cells, columns, rows and formats. */
export function gridCommands(model: DesignModel) {
	const { xml, form, active, datasets, dropped, setDropped, select, apply, gridCells, setGridCells, gridFormats, setGridFormat } = model;
	const gridAt = (key?: string) => findItem(form?.items ?? [], key);
	// The document can change while the window is open.
	const grid = gridAt(dropped?.grid);
	const dataset = datasets.find(({ id }) => id === dropped?.dataset);

	/** Asks which parts of the Grid to write. */
	function askGridBind(item: Component, id: string) {
		select([item.key]);
		setGridCells([]);
		setDropped({ grid: item.key, dataset: id });
	}

	function bindGrid(mode: GridBindMode, summary: boolean) {
		const edits = grid && dataset ? planGridBind(xml, grid.element, dataset, mode, summary, gridFormats[grid.key]) : [];
		if (!edits.length || apply(edits)) {
			setDropped(undefined);
			useEditorStore.setState({ inspectorTab: 'Bind' });
		}
	}

	const gridModelFor = (item: Component) => parseGridModel(xml, indices(item.element));

	/** The format that the canvas shows. */
	function activeFormatFor(item: Component, parsed = gridModelFor(item)) {
		return parsed && resolveFormat(parsed, gridFormats[item.key]);
	}

	/** The selected cells as they are in the current source. Cells that are gone are left out. */
	function selectedGridCells() {
		const [first] = gridCells;
		const item = first && gridAt(first.gridKey);
		const parsed = item && gridModelFor(item);
		const format = parsed?.formats.find(({ id }) => id === first.formatId);
		const cells = gridCells.flatMap(ref => cellStart(format, ref) ?? []);
		return item && parsed && format && cells.length ? { grid: item, model: parsed, format, band: cells[0].band, cells } : undefined;
	}

	function selectGridCells(item: Component, formatId: string, cells: readonly GridCellPos[]) {
		select([item.key]);
		setGridCells(refsOf(item.key, formatId, cells));
	}

	/** Goes back from the cells to the Grid itself. */
	const clearGridCells = () => setGridCells([]);

	/** Applies one edit. The plans throw when the change is not possible. */
	function run(plan: () => TextEditPlan[]) {
		try {
			const edits = plan();
			return edits.length > 0 && apply(edits) ? edits : undefined;
		} catch (error) {
			notifyError(error, 'Grid를 수정할 수 없습니다.');
		}
	}

	/** Selects the cell that covers a place after an edit. */
	function followCell(item: Component, formatId: string, edits: TextEditPlan[], { band, col, row }: GridCellPos) {
		const parsed = parseGridModel(applyPlans(xml, edits), indices(item.element));
		const format = parsed && resolveFormat(parsed, formatId);
		const cell = format && findCellAt(format, band, col, row);
		setGridCells(cell ? refsOf(item.key, formatId, [cell]) : []);
	}

	function resizeGridColumn(item: Component, formatId: string, colIndex: number, width: number) {
		run(() => planColumnResize(xml, indices(item.element), formatId, colIndex, width));
	}

	function insertGridColumn(item: Component, formatId: string, colIndex: number, side: 'left' | 'right') {
		const [first] = gridCells;
		const edits = run(() => planInsertColumn(xml, indices(item.element), formatId, colIndex, side));
		if (edits && first) {
			followCell(item, formatId, edits, { ...first, col: colIndex + Number(side === 'right') });
		}
	}

	function deleteGridColumn(item: Component, formatId: string, colIndex: number) {
		if (run(() => planDeleteColumn(xml, indices(item.element), formatId, colIndex))) {
			clearGridCells();
		}
	}

	function moveGridColumn(item: Component, formatId: string, colIndex: number, direction: 'left' | 'right') {
		const cells = selectedGridCells()?.cells ?? [];
		if (!run(() => planMoveColumn(xml, indices(item.element), formatId, colIndex, direction))) {
			return;
		}
		const target = colIndex + (direction === 'left' ? -1 : 1);
		// A cell merged over both columns stays where it is.
		const moved = ({ col, colspan }: GridCell) => colspan > 1 ? col : col === colIndex ? target : col === target ? colIndex : col;
		setGridCells(refsOf(item.key, formatId, cells.map(cell => ({ ...cell, col: moved(cell) }))));
	}

	function insertGridRow(item: Component, formatId: string, band: GridBand, bandRow: number, side: 'above' | 'below') {
		const [first] = gridCells;
		const edits = run(() => planInsertRow(xml, indices(item.element), formatId, band, bandRow, side));
		if (edits && first) {
			followCell(item, formatId, edits, { band, col: first.col, row: bandRow + Number(side === 'below') });
		}
	}

	function deleteGridRow(item: Component, formatId: string, band: GridBand, bandRow: number) {
		if (run(() => planDeleteRow(xml, indices(item.element), formatId, band, bandRow))) {
			clearGridCells();
		}
	}

	function addGridBand(item: Component, formatId: string, band: GridBand) {
		run(() => planAddBand(xml, indices(item.element), formatId, band));
	}

	function mergeGridCells() {
		const chosen = selectedGridCells();
		if (chosen && run(() => planMergeCells(xml, chosen.model.path, chosen.format.id, chosen.band, chosen.cells))) {
			const { grid: item, format, band, cells } = chosen;
			const col = Math.min(...cells.map(cell => cell.col));
			const row = Math.min(...cells.map(cell => cell.row));
			setGridCells(refsOf(item.key, format.id, [{ band, col, row }]));
		}
	}

	function unmergeGridCells() {
		const chosen = selectedGridCells();
		if (chosen && run(() => planUnmergeCells(xml, chosen.model.path, chosen.format.id, chosen.band, chosen.cells))) {
			setGridCells(refsOf(chosen.grid.key, chosen.format.id, chosen.cells.flatMap(coveredPlaces)));
		}
	}

	/** Shows a Dataset column in the cell it was dropped on. */
	function bindGridCell(item: Component, formatId: string, pos: GridCellPos, datasetId: string, columnId: string) {
		// The document can change while the column is being dragged.
		if (!datasets.some(({ id, columns }) => id === datasetId && columns.includes(columnId))) {
			notify(datasetId + '.' + columnId + ' 컬럼을 찾을 수 없습니다.', true);
			return false;
		}
		let notice = '';
		const done = run(() => {
			const plan = planCellDropBind(xml, indices(item.element), formatId, pos, datasetId, columnId);
			notice = plan.notice;
			return plan.edits;
		});
		if (done) {
			notify(notice);
			model.setTool(undefined);
			selectGridCells(item, formatId, [pos]);
		}
		return Boolean(done);
	}

	/** Sets the same attributes on every selected cell in one Undo step. */
	function changeGridCells(values: Values) {
		run(() => (selectedGridCells()?.cells ?? []).flatMap(({ path }) => planAttributes(xml, path, 'Cell', values)));
	}

	/** Saves the changed cells of the cell table in one Undo step. Nothing is written when one of them is gone. */
	function applyGridCellsTable(gridKey: string, formatId: string, changes: readonly { pos: GridCellPos; attrs: Values }[]): boolean {
		if (!changes.length) {
			return true;
		}
		let unchanged = false;
		const done = run(() => {
			const item = gridAt(gridKey);
			const format = item && gridModelFor(item)?.formats.find(({ id }) => id === formatId);
			const edits = changes.flatMap(({ pos, attrs }) => {
				const cell = cellStart(format, pos);
				if (!cell) {
					throw new Error('편집하던 셀을 찾을 수 없습니다. 최신 화면에서 다시 시도해 주세요.');
				}
				return planAttributes(xml, cell.path, 'Cell', attrs);
			});
			unchanged = !edits.length;
			return edits;
		});
		return unchanged || Boolean(done);
	}

	/** Writes what the Grid Contents Editor changed in one Undo step. An empty `formatid` removes the attribute. */
	function applyGridFormats(gridKey: string, formatsXml: string, formatid?: string, binddataset?: string): boolean {
		return Boolean(run(() => {
			const item = gridAt(gridKey);
			if (!item) {
				throw new Error('편집하던 Grid를 찾을 수 없습니다.');
			}
			return planReplaceFormats(xml, indices(item.element), formatsXml, formatid, binddataset);
		}));
	}

	/** Copies the shown format under a new ID and shows it. */
	function addGridFormat(item: Component, newId: string) {
		const done = run(() => planAddFormat(xml, indices(item.element), newId, activeFormatFor(item)?.id));
		if (done) {
			setGridFormat(item.key, newId);
		}
		return Boolean(done);
	}

	function deleteGridFormat(item: Component, formatId: string) {
		if (run(() => planDeleteFormat(xml, indices(item.element), formatId))) {
			// An empty ID shows the format that the runtime shows first.
			setGridFormat(item.key, '');
		}
	}

	function setGridDefaultFormat(item: Component, formatId: string) {
		run(() => planSetFormatId(xml, indices(item.element), formatId));
	}

	/** Element that Source shows for the selection: a cell, a component, or nothing for the Form. */
	function sourceElement() {
		const path = selectedGridCells()?.cells[0].path;
		return path && form ? elementOf(form.element.ownerDocument, path) : active?.element;
	}

	return {
		gridDrop: grid && dataset && { grid, dataset }, askGridBind, bindGrid, closeGridBind: () => setDropped(undefined),
		gridModelFor, activeFormatFor, selectedGridCells, selectGridCells, clearGridCells, sourceElement,
		resizeGridColumn, insertGridColumn, deleteGridColumn, moveGridColumn, insertGridRow, deleteGridRow, addGridBand,
		mergeGridCells, unmergeGridCells, bindGridCell, changeGridCells, applyGridCellsTable, applyGridFormats,
		addGridFormat, deleteGridFormat, setGridDefaultFormat,
	};
}
