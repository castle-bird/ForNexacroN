import { cellsInRect, type GridBand, type GridCell, type GridFormat } from '../../core/gridModel';

export interface Place { col: number; row: number }
interface CellTarget { kind: 'cell'; band: GridBand; anchor: Place; focus: Place }
export type Axis = 'column' | 'row';
/** Selected column or row headers, in order. A range starts at `anchor`. */
export interface AxisTarget { kind: Axis; indices: number[]; anchor: number }
/** The selected part of the format. A range of cells is kept by its corners, so that it survives Undo. */
export type ContentsTarget = CellTarget | AxisTarget | { kind: 'band'; band: GridBand };

export function cellTarget({ band, col, row }: GridCell, from?: ContentsTarget): CellTarget {
	const focus = { col, row };
	return { kind: 'cell', band, anchor: from?.kind === 'cell' && from.band === band ? from.anchor : focus, focus };
}

export const targetCells = (format: GridFormat, target: ContentsTarget) =>
	target.kind === 'cell' ? cellsInRect(format, target.band, target.anchor, target.focus) : [];

export const isAxis = (target?: ContentsTarget): target is AxisTarget => target?.kind === 'column' || target?.kind === 'row';

const inOrder = (indices: Iterable<number>) => [...new Set(indices)].sort((a, b) => a - b);

export const axisTarget = (kind: Axis, index: number): AxisTarget => ({ kind, indices: [index], anchor: index });

/** Every header from the anchor to another one, besides those in `kept`. */
export function axisRange(kind: Axis, anchor: number, index: number, kept: readonly number[] = []): AxisTarget {
	const first = Math.min(anchor, index);
	return { kind, anchor, indices: inOrder([...kept, ...Array.from({ length: Math.abs(anchor - index) + 1 }, (_, offset) => first + offset)]) };
}

/** Adds a header to the selection or takes it out. Nothing is selected without the last one. */
export function axisToggle(kind: Axis, index: number, from?: ContentsTarget): AxisTarget | undefined {
	const old = from?.kind === kind ? (from as AxisTarget).indices : [];
	const indices = old.includes(index) ? old.filter(item => item !== index) : inOrder([...old, index]);
	return indices.length ? { kind, indices, anchor: index } : undefined;
}

export const targetColumns = (format: GridFormat, target?: ContentsTarget) =>
	target?.kind === 'column' ? target.indices.flatMap(index => format.columns[index] ?? []) : [];

export const targetRows = (format: GridFormat, target?: ContentsTarget) =>
	target?.kind === 'row' ? target.indices.flatMap(index => format.rows[index] ?? []) : [];
