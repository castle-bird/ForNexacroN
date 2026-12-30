import { moveColumnProblem } from '../../core/gridEdit';
import { mergeProblem, unmergeProblem } from '../../core/gridMerge';
import { bandRows, gridBands, type GridBand } from '../../core/gridModel';
import type { Component } from '../design/components';
import { useDesign } from '../design/designContext';
import { MenuItem, MenuSeparator, Submenu } from './menu';

const bandNames: Record<GridBand, string> = { head: 'Head', body: 'Body', summary: 'Summary' };

/** The part of the component menu that edits a Grid: its cells when some are selected, or the whole Grid. */
export function GridMenu({ grid }: { grid: Component }) {
	const design = useDesign();
	const chosen = design.selectedGridCells();
	const format = chosen?.format ?? design.activeFormatFor(grid);
	if (!format) {
		return null;
	}
	const missing = format.columns.length ? gridBands.filter(band => !bandRows(format, band).length) : [];
	const addBand = missing.length > 0 && (
		<Submenu label="구역 추가">
			{missing.map(band => <MenuItem key={band} label={bandNames[band] + ' 추가'} action={() => design.addGridBand(grid, format.id, band)} />)}
		</Submenu>
	);
	const table = <MenuItem label="셀 속성표..." action={() => design.setCellsEditor(grid.key)} />;
	if (!chosen) {
		return (
			<>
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
			{table}
			<MenuItem label="Grid 선택" shortcut="F2" action={design.clearGridCells} />
			<MenuSeparator />
		</>
	);
}
