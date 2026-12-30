import { isTag, type Element } from 'domhandler';
import { decodeAttribute, elementAt } from './designEdit';

export type GridBand = 'head' | 'body' | 'summary';
type GridColumnBand = 'left' | 'body' | 'right';
interface GridColumn { index: number; size: number; band: GridColumnBand; path: number[] }
export interface GridRow { index: number; bandRow: number; size: number; band: GridBand; path: number[] }
export interface GridCell {
	index: number;
	band: GridBand;
	col: number;
	row: number;
	colspan: number;
	rowspan: number;
	attrs: Record<string, string>;
	hasSubcell: boolean;
	path: number[];
}
export interface GridFormat {
	id: string;
	path: number[];
	columns: GridColumn[];
	rows: GridRow[];
	bands: Record<GridBand, GridCell[]>;
}
export interface GridModel { formats: GridFormat[]; formatid: string; binddataset: string; path: number[] }
export interface GridCellPos { band: GridBand; col: number; row: number }
export interface BandMatrixSlot { cell?: GridCell; origin: boolean }

export const gridBands = ['head', 'body', 'summary'] as const;
/** These cell attributes are edited by the Grid's structural commands. */
export const cellPositionAttributes: readonly string[] = ['col', 'row', 'colspan', 'rowspan'];

function normalizeRowBand(raw?: string): GridBand {
	if (raw === 'summ' || raw === 'summary') {
		return 'summary';
	}
	return raw === 'head' ? 'head' : 'body';
}

function normalizeColBand(raw?: string): GridColumnBand {
	return raw === 'left' || raw === 'right' ? raw : 'body';
}

function childTags(parent: Element, path: number[], tag: string) {
	return parent.children.filter(isTag).flatMap((node, index) =>
		node.name === tag ? [{ node, path: [...path, index] }] : []);
}

function sectionChildren(parent: Element, path: number[], section: string, tag: string) {
	const child = childTags(parent, path, section)[0];
	return child ? childTags(child.node, child.path, tag) : [];
}

function attributes(node: Element): Record<string, string> {
	return Object.fromEntries(Object.entries(node.attribs).map(([name, value]) => [name, decodeAttribute(value)]));
}

function sizeOf(raw: string | undefined, fallback: number): number {
	if (raw === undefined || raw.trim() === '') {
		return fallback;
	}
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function parseFormat(node: Element, path: number[]): GridFormat {
	const columns = sectionChildren(node, path, 'Columns', 'Column').map(({ node, path }, index) => {
		const attrs = attributes(node);
		return { index, size: sizeOf(attrs.size, 80), band: normalizeColBand(attrs.band), path };
	});
	const rowCount = { head: 0, body: 0, summary: 0 };
	const rows = sectionChildren(node, path, 'Rows', 'Row').map(({ node, path }, index) => {
		const attrs = attributes(node);
		const band = normalizeRowBand(attrs.band);
		return { index, bandRow: rowCount[band]++, size: sizeOf(attrs.size, 24), band, path };
	});
	const bands: GridFormat['bands'] = { head: [], body: [], summary: [] };
	const bandNodes = childTags(node, path, 'Band');
	for (const band of gridBands) {
		const section = bandNodes.find(({ node }) => decodeAttribute(node.attribs.id ?? '') === band);
		if (section) {
			bands[band] = childTags(section.node, section.path, 'Cell').map(({ node, path }, index) => {
				const attrs = attributes(node);
				return {
					index, band, path, attrs,
					col: Number(attrs.col) || 0, row: Number(attrs.row) || 0,
					colspan: Math.max(1, Number(attrs.colspan) || 1),
					rowspan: Math.max(1, Number(attrs.rowspan) || 1),
					hasSubcell: node.children.some(child => isTag(child) && child.name === 'Cell'),
				};
			});
		}
	}
	return { id: decodeAttribute(node.attribs.id ?? ''), path, columns, rows, bands };
}

export function parseGridModel(xml: string, gridPath: number[]): GridModel | undefined {
	const grid = elementAt(xml, gridPath);
	if (grid?.name !== 'Grid') {
		return;
	}
	return {
		path: gridPath, formatid: decodeAttribute(grid.attribs.formatid ?? ''), binddataset: decodeAttribute(grid.attribs.binddataset ?? ''),
		formats: sectionChildren(grid, gridPath, 'Formats', 'Format').map(({ node, path }) => parseFormat(node, path)),
	};
}

export function resolveFormat(model: GridModel, formatId?: string): GridFormat | undefined {
	for (const id of [formatId, model.formatid, 'default']) {
		const match = id && model.formats.find(format => format.id === id);
		if (match) {
			return match;
		}
	}
	return model.formats[0];
}

export function bandRows(format: GridFormat, band: GridBand): GridRow[] {
	return format.rows.filter(row => row.band === band);
}

export function findCellAt(format: GridFormat, band: GridBand, col: number, row: number): GridCell | undefined {
	const cells = format.bands[band];
	return cells.find(cell => cell.col === col && cell.row === row) ??
		cells.find(cell => cell.col <= col && col < cell.col + cell.colspan &&
			cell.row <= row && row < cell.row + cell.rowspan);
}

export function bandMatrix(format: GridFormat, band: GridBand): BandMatrixSlot[][] {
	const rows = bandRows(format, band).length;
	const cols = format.columns.length;
	const slots = Array.from({ length: rows }, () =>
		Array.from({ length: cols }, (): BandMatrixSlot => ({ cell: undefined, origin: true })));
	for (const cell of format.bands[band]) {
		for (let row = Math.max(0, Math.ceil(cell.row)); row < Math.min(rows, cell.row + cell.rowspan); row++) {
			for (let col = Math.max(0, Math.ceil(cell.col)); col < Math.min(cols, cell.col + cell.colspan); col++) {
				const origin = row === cell.row && col === cell.col;
				const slot = slots[row][col];
				if (!slot.cell || (origin && !slot.origin)) {
					slots[row][col] = { cell, origin };
				}
			}
		}
	}
	return slots;
}

export interface GridBounds { left: number; top: number; right: number; bottom: number }

export function cellBounds(cell: GridCell): GridBounds {
	return { left: cell.col, top: cell.row, right: cell.col + cell.colspan, bottom: cell.row + cell.rowspan };
}

export function overlaps(a: GridBounds, b: GridBounds): boolean {
	return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

type Position = Pick<GridCellPos, 'col' | 'row'>;

export function cellsInRect(format: GridFormat, band: GridBand, anchor: Position, focus: Position): GridCell[] {
	const anchorCell = findCellAt(format, band, anchor.col, anchor.row);
	const rect = {
		left: Math.min(anchor.col, focus.col), top: Math.min(anchor.row, focus.row),
		right: Math.max(anchor.col, focus.col) + 1, bottom: Math.max(anchor.row, focus.row) + 1,
	};
	const pending = new Set(format.bands[band]);
	const selected: GridCell[] = [];
	let added: number;
	do {
		added = 0;
		for (const cell of pending) {
			const bounds = cellBounds(cell);
			if (!overlaps(rect, bounds)) {
				continue;
			}
			rect.left = Math.min(rect.left, bounds.left);
			rect.top = Math.min(rect.top, bounds.top);
			rect.right = Math.max(rect.right, bounds.right);
			rect.bottom = Math.max(rect.bottom, bounds.bottom);
			pending.delete(cell);
			selected.push(cell);
			added++;
		}
	} while (added && pending.size);
	return selected.sort((a, b) =>
		Number(b === anchorCell) - Number(a === anchorCell) || a.row - b.row || a.col - b.col);
}
