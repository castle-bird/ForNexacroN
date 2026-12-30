import { insertChildren } from '../../core/designEdit';
import {
	moveColumnProblem, planAddBand, planDeleteColumn, planDeleteRow, planInsertColumn, planInsertRow, planMoveColumn,
} from '../../core/gridEdit';
import { mergeProblem, planMergeCells, planUnmergeCells, unmergeProblem } from '../../core/gridMerge';
import { bandRows, findCellAt, gridBands, type GridBand, type GridFormat } from '../../core/gridModel';
import { childPath, requireFormat, sectionXml } from '../../core/gridXml';
import type { TextEditPlan } from '../../core/xfdl';
import type { Component } from '../design/components';
import { useDesign } from '../design/designContext';
import { axisTarget, cellTarget, targetCells, targetColumns, targetRows, type ContentsTarget } from './gridContentsTarget';
import { Menu, MenuItem, MenuSeparator, Submenu } from './menu';

const bandNames: Record<GridBand, string> = { head: 'Head', body: 'Body', summary: 'Summary' };

/** The part of the component menu that edits a Grid: its cells when some are selected, or the whole Grid. */
export function GridMenu({ grid }: { grid: Component }) {
	const design = useDesign();
	const chosen = design.selectedGridCells();
	const format = chosen?.format ?? design.activeFormatFor(grid);
	const contents = <MenuItem label="Grid 편집..." action={() => design.setContentsEditor(grid.key)} />;
	if (!format) {
		return <>{contents}<MenuSeparator /></>;
	}
	const missing = format.columns.length ? gridBands.filter(band => !bandRows(format, band).length) : [];
	const addBand = missing.map(band => (
		<MenuItem key={band} label={bandNames[band] + ' 추가'} action={() => design.addGridBand(grid, format.id, band)} />
	));
	const table = <MenuItem label="셀 속성표..." action={() => design.setCellsEditor(grid.key)} />;
	if (!chosen) {
		return (
			<>
				{contents}
				{table}
				{addBand}
				<MenuSeparator />
			</>
		);
	}
	const { band, cells } = chosen;
	const [{ col, row, colspan, rowspan }] = cells;
	const merge = mergeProblem(format, band, cells);
	const unmerge = unmergeProblem(format, band, cells);
	const toLeft = moveColumnProblem(format, col, 'left');
	const toRight = moveColumnProblem(format, col, 'right');
	return (
		<>
			<MenuItem label="셀 병합" disabled={!!merge} title={merge} action={design.mergeGridCells} />
			<MenuItem label="병합 해제" disabled={!!unmerge} title={unmerge} action={design.unmergeGridCells} />
			<MenuSeparator />
			<Submenu label="열">
				<MenuItem label="왼쪽에 추가" action={() => design.insertGridColumn(grid, format.id, col, 'left')} />
				<MenuItem label="오른쪽에 추가" action={() => design.insertGridColumn(grid, format.id, col + colspan - 1, 'right')} />
				<MenuItem label="왼쪽으로 이동" disabled={!!toLeft} title={toLeft} action={() => design.moveGridColumn(grid, format.id, col, 'left')} />
				<MenuItem label="오른쪽으로 이동" disabled={!!toRight} title={toRight} action={() => design.moveGridColumn(grid, format.id, col, 'right')} />
				<MenuItem label="열 삭제" disabled={format.columns.length <= 1} action={() => design.deleteGridColumn(grid, format.id, col)} />
			</Submenu>
			<Submenu label="행">
				<MenuItem label="위에 추가" action={() => design.insertGridRow(grid, format.id, band, row, 'above')} />
				<MenuItem label="아래에 추가" action={() => design.insertGridRow(grid, format.id, band, row + rowspan - 1, 'below')} />
				<MenuItem label="행 삭제" disabled={format.rows.length <= 1} action={() => design.deleteGridRow(grid, format.id, band, row)} />
			</Submenu>
			{addBand}
			<MenuSeparator />
			{contents}
			{table}
			<MenuItem label="Grid 선택" shortcut="F2" action={design.clearGridCells} />
			<MenuSeparator />
		</>
	);
}

/** One edit of the draft. The plans throw when the change is not possible. */
export type ContentsStep = (xml: string, formatId: string) => TextEditPlan[];

export interface ContentsAction {
	label: string;
	/** Why it cannot run. */
	problem?: string;
	run: () => void;
}

const firstColumn: ContentsStep = (xml, formatId) => {
	const { path, rows, bandMeta } = requireFormat(xml, [], formatId);
	const column = '<Column size="80"/>';
	const columns = childPath(xml, path, 'Columns');
	const first = rows.length || Object.values(bandMeta).some(Boolean) ? 0 : undefined;
	return columns ? insertChildren(xml, columns, 'Columns', [column]) : insertChildren(xml, path, 'Format', sectionXml('Columns', [column]), first);
};

/** What the toolbar and the menu of the Grid Contents Editor do with the selected part of a format. */
export function contentsActions({ format, target, edit, select }: {
	format?: GridFormat;
	target?: ContentsTarget;
	/** Applies the steps as one Undo step and returns the format after them. */
	edit: (...steps: ContentsStep[]) => GridFormat | undefined;
	select: (target?: ContentsTarget) => void;
}) {
	const cells = format && target ? targetCells(format, target) : [];
	const anchor = target?.kind === 'cell' ? cells[0] : undefined;
	/** Indices of the selected columns, or the first column of the cell. */
	const columns = anchor ? [anchor.col] : format ? targetColumns(format, target).map(({ index }) => index) : [];
	const [column] = columns;
	const lastColumn = columns.at(-1);
	const chosenRows = format ? targetRows(format, target) : [];
	/** Selected rows, or the first row of the cell. */
	const rows = anchor ? [{ band: anchor.band, bandRow: anchor.row }] : chosenRows;
	const [firstRow] = rows;
	const lastRow = anchor ? { band: anchor.band, bandRow: anchor.row + anchor.rowspan - 1 } : rows.at(-1);
	const noFormat = format ? undefined : '편집할 Format이 없습니다.';

	/** Keeps the kind of the selection, at its new place. */
	function follow(next: GridFormat | undefined, place: { column?: number; row?: number }) {
		if (next && target?.kind === 'column' && place.column !== undefined) {
			select(axisTarget('column', place.column));
		} else if (next && target?.kind === 'row' && place.row !== undefined) {
			select(axisTarget('row', place.row));
		} else if (next && anchor) {
			const cell = findCellAt(next, anchor.band, place.column ?? anchor.col, place.row ?? anchor.row);
			select(cell && cellTarget(cell));
		}
	}

	function insertColumn(side: 'left' | 'right') {
		if (!format?.columns.length) {
			edit(firstColumn);
			return;
		}
		const at = side === 'left' ? column ?? 0 : (lastColumn ?? format.columns.length - 1) + (anchor?.colspan ?? 1) - 1;
		follow(edit((xml, id) => planInsertColumn(xml, [], id, at, side)), { column: at + Number(side === 'right') });
	}

	function insertRow(side: 'above' | 'below') {
		if (!format) {
			return;
		}
		const beside = side === 'above' ? firstRow : lastRow;
		const band = beside?.band ?? (target?.kind === 'band' ? target.band : 'body');
		const count = bandRows(format, band).length;
		if (!count) {
			addBandRow(band);
			return;
		}
		const at = beside?.bandRow ?? (side === 'above' ? 0 : count - 1);
		const next = edit((xml, id) => planInsertRow(xml, [], id, band, at, side));
		const placed = at + Number(side === 'below');
		follow(next, { row: target?.kind === 'row' && next ? bandRows(next, band)[placed].index : placed });
	}

	/** Moves every selected column by one place. The first one in that direction goes first and makes room for the next. */
	function moveColumns(direction: 'left' | 'right') {
		const by = direction === 'left' ? -1 : 1;
		const ordered = direction === 'left' ? columns : [...columns].reverse();
		const next = edit(...ordered.map((index): ContentsStep => (xml, id) => planMoveColumn(xml, [], id, index, direction)));
		if (next && target?.kind === 'column') {
			select({ ...target, indices: columns.map(index => index + by), anchor: target.anchor + by });
		} else {
			follow(next, { column: anchor && anchor.colspan > 1 ? column : column + by });
		}
	}

	/** Adds a row at the bottom of a band. The first one also makes the band. */
	function addBandRow(band: GridBand) {
		const next = edit(...format?.columns.length ? [] : [firstColumn], (xml, id) => {
			const count = bandRows(requireFormat(xml, [], id), band).length;
			return count ? planInsertRow(xml, [], id, band, count - 1, 'below') : planAddBand(xml, [], id, band);
		});
		if (next) {
			select(axisTarget('row', bandRows(next, band).at(-1)!.index));
		}
	}

	const pickColumn = column === undefined ? '열이나 셀을 먼저 선택해 주세요.' : undefined;
	const pickCells = '셀을 먼저 선택해 주세요.';
	const action = (label: string, run: () => unknown, problem?: string): ContentsAction => ({ label, problem: noFormat ?? problem, run: () => void run() });
	return {
		insertLeft: action('왼쪽 열 추가', () => insertColumn('left')),
		insertRight: action('오른쪽 열 추가', () => insertColumn('right')),
		moveLeft: action('왼쪽으로 열 이동', () => moveColumns('left'), pickColumn ?? moveColumnProblem(format!, column, 'left')),
		moveRight: action('오른쪽으로 열 이동', () => moveColumns('right'), pickColumn ?? moveColumnProblem(format!, lastColumn!, 'right')),
		deleteColumn: action('열 삭제', () => edit(...[...columns].reverse().map((index): ContentsStep => (xml, id) => planDeleteColumn(xml, [], id, index))) && select(),
			pickColumn ?? (columns.length >= format!.columns.length ? '열은 한 개 이상 남겨야 합니다.' : undefined)),
		insertAbove: action('위 행 추가', () => insertRow('above')),
		insertBelow: action('아래 행 추가', () => insertRow('below')),
		deleteRow: action('행 삭제', () => edit(...[...rows].reverse().map(({ band, bandRow }): ContentsStep => (xml, id) => planDeleteRow(xml, [], id, band, bandRow))) && select(),
			!rows.length ? '행이나 셀을 먼저 선택해 주세요.' : rows.length >= format!.rows.length ? '행은 한 개 이상 남겨야 합니다.' : undefined),
		bands: gridBands.map(band => ({ name: bandNames[band], ...action(bandNames[band] + ' 추가', () => addBandRow(band)) })),
		merge: action('셀 병합', () => {
			const [col, top] = [Math.min(...cells.map(cell => cell.col)), Math.min(...cells.map(cell => cell.row))];
			if (edit((xml, id) => planMergeCells(xml, [], id, anchor!.band, cells))) {
				select({ kind: 'cell', band: anchor!.band, anchor: { col, row: top }, focus: { col, row: top } });
			}
		}, anchor ? mergeProblem(format!, anchor.band, cells) : pickCells),
		unmerge: action('병합 해제', () => edit((xml, id) => planUnmergeCells(xml, [], id, anchor!.band, cells)),
			anchor ? unmergeProblem(format!, anchor.band, cells) : pickCells),
	};
}

export type ContentsActions = ReturnType<typeof contentsActions>;

/** Context menu of the canvas in the Grid Contents Editor. */
export function ContentsMenu({ x, y, actions, onClose }: { x: number; y: number; actions: ContentsActions; onClose: () => void }) {
	const item = ({ label, problem, run }: ContentsAction) => <MenuItem key={label} label={label} disabled={!!problem} title={problem} action={run} />;
	return (
		<Menu key={x + ',' + y} x={x} y={y} onClose={onClose}>
			{[actions.merge, actions.unmerge].map(item)}
			<MenuSeparator />
			{[actions.insertLeft, actions.insertRight, actions.moveLeft, actions.moveRight, actions.deleteColumn].map(item)}
			<MenuSeparator />
			{[actions.insertAbove, actions.insertBelow, actions.deleteRow].map(item)}
			<MenuSeparator />
			{actions.bands.map(item)}
		</Menu>
	);
}
