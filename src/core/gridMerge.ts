import { planAttributes, removeElement } from './designEdit';
import { bandRows, cellBounds, overlaps, type GridBand, type GridCell, type GridFormat } from './gridModel';
import { gridCellXml, insertBandCells, requireFormat } from './gridXml';
import type { TextEditPlan } from './xfdl';

function currentSelection(format: GridFormat, band: GridBand, cells: readonly GridCell[]): GridCell[] {
	const selected = new Set<GridCell>();
	for (const cell of cells) {
		const current = format.bands[band][cell.index];
		if (!current || current.band !== cell.band || current.path.join('.') !== cell.path.join('.') ||
			current.col !== cell.col || current.row !== cell.row ||
			current.colspan !== cell.colspan || current.rowspan !== cell.rowspan) {
			throw new Error('선택한 셀이 변경되었습니다. 다시 선택해 주세요.');
		}
		selected.add(current);
	}
	return [...selected];
}

function mergeBounds(cells: GridCell[]) {
	return cells.map(cellBounds).reduce((a, b) => ({
		left: Math.min(a.left, b.left), top: Math.min(a.top, b.top),
		right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom),
	}));
}

function hasValidSlots(format: GridFormat, band: GridBand, cells: GridCell[]) {
	const rows = bandRows(format, band).length;
	return cells.every(cell => {
		const { left, top, right, bottom } = cellBounds(cell);
		return [left, top, right, bottom].every(Number.isSafeInteger) &&
			left >= 0 && top >= 0 && right <= format.columns.length && bottom <= rows;
	});
}

function mergeSelection(format: GridFormat, band: GridBand, cells: readonly GridCell[]) {
	const selected = currentSelection(format, band, cells);
	if (selected.length < 2) {
		throw new Error('병합하려면 서로 다른 셀을 두 개 이상 선택해 주세요.');
	}
	if (selected.some(cell => cell.hasSubcell)) {
		throw new Error('하위 셀이 있는 셀은 병합할 수 없습니다.');
	}
	const bounds = mergeBounds(selected);
	const size = (bounds.right - bounds.left) * (bounds.bottom - bounds.top);
	const covered = selected.reduce((total, cell) => total + cell.colspan * cell.rowspan, 0);
	const slots = selected.map(cellBounds);
	if (!hasValidSlots(format, band, selected) || size !== covered ||
		slots.some((slot, index) => slots.slice(0, index).some(other => overlaps(slot, other)))) {
		throw new Error('빈칸이나 겹침이 없는 직사각형만 병합할 수 있습니다.');
	}
	return { selected, bounds };
}

function unmergeSelection(format: GridFormat, band: GridBand, cells: readonly GridCell[]) {
	const merged = currentSelection(format, band, cells).filter(cell => cell.colspan > 1 || cell.rowspan > 1);
	if (!merged.length) {
		throw new Error('병합된 셀을 한 개 이상 선택해 주세요.');
	}
	if (merged.some(cell => cell.hasSubcell)) {
		throw new Error('하위 셀이 있는 셀은 병합을 해제할 수 없습니다.');
	}
	if (!hasValidSlots(format, band, merged)) {
		throw new Error('밴드 범위를 벗어난 셀은 병합을 해제할 수 없습니다.');
	}
	return merged;
}

export function mergeProblem(format: GridFormat, band: GridBand, cells: readonly GridCell[]): string | undefined {
	try {
		mergeSelection(format, band, cells);
	} catch (error) {
		return (error as Error).message;
	}
}

export function unmergeProblem(format: GridFormat, band: GridBand, cells: readonly GridCell[]): string | undefined {
	try {
		unmergeSelection(format, band, cells);
	} catch (error) {
		return (error as Error).message;
	}
}

export function planMergeCells(
	xml: string, gridPath: number[], formatId: string | undefined, band: GridBand, cells: readonly GridCell[],
): TextEditPlan[] {
	const { selected, bounds } = mergeSelection(requireFormat(xml, gridPath, formatId), band, cells);
	const { left, top, right, bottom } = bounds;
	const colSpan = right - left;
	const rowSpan = bottom - top;
	return selected.flatMap(cell => cell.col === left && cell.row === top ?
		planAttributes(xml, cell.path, 'Cell', {
			colspan: colSpan === 1 ? undefined : String(colSpan),
			rowspan: rowSpan === 1 ? undefined : String(rowSpan),
		}) : removeElement(xml, cell.path, 'Cell') ?? []);
}

export function planUnmergeCells(
	xml: string, gridPath: number[], formatId: string | undefined, band: GridBand, cells: readonly GridCell[],
): TextEditPlan[] {
	const format = requireFormat(xml, gridPath, formatId);
	const merged = unmergeSelection(format, band, cells);
	const edits: TextEditPlan[] = [];
	const fresh: string[] = [];
	for (const cell of merged) {
		edits.push(...planAttributes(xml, cell.path, 'Cell', { colspan: undefined, rowspan: undefined }));
		const { left, top, right, bottom } = cellBounds(cell);
		for (let row = top; row < bottom; row++) {
			for (let col = left; col < right; col++) {
				if (row !== top || col !== left) {
					fresh.push(gridCellXml(col, row));
				}
			}
		}
	}
	return [...edits, ...insertBandCells(xml, format, band, fresh)];
}
