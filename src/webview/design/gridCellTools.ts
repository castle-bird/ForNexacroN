import { bandMatrix, type GridBand, type GridCell, type GridCellPos, type GridFormat } from '../../core/gridModel';
import type { GridCellRef } from '../store';

/** The cell drawn under an event target or a point of the canvas. */
export function cellNode(target: EventTarget | null | undefined) {
	return target instanceof Element ? target.closest<HTMLElement>('[data-grid-cell]') ?? undefined : undefined;
}

export function cellPos({ dataset }: HTMLElement): GridCellPos {
	return { band: dataset.band as GridBand, col: Number(dataset.col), row: Number(dataset.row) };
}

export const samePlace = (a: GridCellPos, b: GridCellPos) => a.band === b.band && a.col === b.col && a.row === b.row;

/** The cell that starts exactly there. A place inside a merged cell is not a cell of its own. */
export function cellStart(format: GridFormat | undefined, pos: GridCellPos): GridCell | undefined {
	return format?.bands[pos.band].find(cell => samePlace(cell, pos));
}

export function refsOf(gridKey: string, formatId: string, cells: readonly GridCellPos[]): GridCellRef[] {
	return cells.map(({ band, col, row }) => ({ gridKey, formatId, band, col, row }));
}

/** Every place that a merged cell covers. */
export function coveredPlaces({ band, col, row, colspan, rowspan }: GridCell): GridCellPos[] {
	return Array.from({ length: colspan * rowspan }, (_, index) =>
		({ band, col: col + index % colspan, row: row + Math.floor(index / colspan) }));
}

/** Element at a path of child indices from the root of the document. */
export function elementOf(document: Document, path: readonly number[]) {
	return path.reduce<Element | undefined>((node, index) => node?.children[index], document.documentElement);
}

/** One `td`. Without a cell it fills a place that the source leaves empty. */
export interface GridSlot {
	cell?: GridCell;
	col: number;
	colSpan: number;
	rowSpan: number;
}

/** The `td`s of each row. Spans stop at the band and at other cells, so that broken sources keep the shape of the table. */
export function bandSlots(format: GridFormat, band: GridBand): GridSlot[][] {
	const matrix = bandMatrix(format, band);
	const taken = matrix.map(row => row.map(() => false));
	return matrix.map((slots, row) => slots.flatMap(({ cell, origin }, col) => {
		if (taken[row][col]) {
			return [];
		}
		if (!cell || !origin) {
			return [{ col, colSpan: 1, rowSpan: 1 }];
		}
		const free = (y: number, x: number) => matrix[y]?.[x]?.cell === cell && !taken[y][x];
		let colSpan = 1;
		while (free(row, col + colSpan)) {
			colSpan++;
		}
		const columns = Array.from({ length: colSpan }, (_, index) => col + index);
		let rowSpan = 1;
		while (columns.every(x => free(row + rowSpan, x))) {
			rowSpan++;
		}
		for (let y = row; y < row + rowSpan; y++) {
			columns.forEach(x => {
				taken[y][x] = true;
			});
		}
		return [{ cell, col, colSpan, rowSpan }];
	}));
}
