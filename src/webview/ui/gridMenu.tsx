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
import { cellTarget, targetCells, type ContentsTarget } from './gridContentsCanvas';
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
	const column = target?.kind === 'column' ? format?.columns[target.index]?.index : anchor?.col;
	const chosenRow = target?.kind === 'row' ? format?.rows[target.index] : undefined;
	const row = chosenRow ? { band: chosenRow.band, first: chosenRow.bandRow, last: chosenRow.bandRow }
		: anchor && { band: anchor.band, first: anchor.row, last: anchor.row + anchor.rowspan - 1 };
	const noFormat = format ? undefined : '편집할 Format이 없습니다.';

	/** Keeps the kind of the selection, at its new place. */
	function follow(next: GridFormat | undefined, place: { column?: number; row?: number }) {
		if (next && target?.kind === 'column') {
			select({ kind: 'column', index: place.column ?? target.index });
		} else if (next && target?.kind === 'row' && place.row !== undefined) {
			select({ kind: 'row', index: place.row });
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
		const at = side === 'left' ? column ?? 0 : (column ?? format.columns.length - 1) + (anchor?.colspan ?? 1) - 1;
		follow(edit((xml, id) => planInsertColumn(xml, [], id, at, side)), { column: at + Number(side === 'right') });
	}

	function insertRow(side: 'above' | 'below') {
		if (!format) {
			return;
		}
		const band = row?.band ?? (target?.kind === 'band' ? target.band : 'body');
		const count = bandRows(format, band).length;
		if (!count) {
			addBand(band);
			return;
		}
		const at = side === 'above' ? row?.first ?? 0 : row?.last ?? count - 1;
		const next = edit((xml, id) => planInsertRow(xml, [], id, band, at, side));
		const placed = at + Number(side === 'below');
		follow(next, { row: target?.kind === 'row' && next ? bandRows(next, band)[placed].index : placed });
	}

	function moveColumn(direction: 'left' | 'right') {
		if (column !== undefined) {
			follow(edit((xml, id) => planMoveColumn(xml, [], id, column, direction)), {
				column: anchor && anchor.colspan > 1 ? column : column + (direction === 'left' ? -1 : 1),
			});
		}
	}

	const addBand = (band: GridBand) => edit(...format?.columns.length ? [] : [firstColumn], (xml, id) => planAddBand(xml, [], id, band));
	const pickColumn = column === undefined ? '열이나 셀을 먼저 선택해 주세요.' : undefined;
	const pickCells = '셀을 먼저 선택해 주세요.';
	const action = (label: string, run: () => unknown, problem?: string): ContentsAction => ({ label, problem: noFormat ?? problem, run: () => void run() });
	return {
		insertLeft: action('왼쪽 열 추가', () => insertColumn('left')),
		insertRight: action('오른쪽 열 추가', () => insertColumn('right')),
		moveLeft: action('왼쪽으로 열 이동', () => moveColumn('left'), pickColumn ?? moveColumnProblem(format!, column!, 'left')),
		moveRight: action('오른쪽으로 열 이동', () => moveColumn('right'), pickColumn ?? moveColumnProblem(format!, column!, 'right')),
		deleteColumn: action('열 삭제', () => edit((xml, id) => planDeleteColumn(xml, [], id, column!)) && select(),
			pickColumn ?? (format!.columns.length <= 1 ? '마지막 열은 삭제할 수 없습니다.' : undefined)),
		insertAbove: action('위 행 추가', () => insertRow('above')),
		insertBelow: action('아래 행 추가', () => insertRow('below')),
		deleteRow: action('행 삭제', () => edit((xml, id) => planDeleteRow(xml, [], id, row!.band, row!.first)) && select(),
			!row ? '행이나 셀을 먼저 선택해 주세요.' : format!.rows.length <= 1 ? '마지막 행은 삭제할 수 없습니다.' : undefined),
		bands: gridBands.map(band => action(bandNames[band] + ' 추가', () => addBand(band),
			format && bandRows(format, band).length ? '이미 있는 밴드입니다.' : undefined)),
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
