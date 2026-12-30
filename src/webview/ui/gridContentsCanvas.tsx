import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type Ref } from 'react';
import {
	bandRows, cellsInRect, findCellAt, gridBands, type GridBand, type GridCell, type GridColumn, type GridFormat,
} from '../../core/gridModel';
import { bandSlots } from '../design/gridCellTools';
import { notify } from '../store';
import { capturePointer } from './pointerCapture';

interface Place { col: number; row: number }
interface CellTarget { kind: 'cell'; band: GridBand; anchor: Place; focus: Place }
/** The selected part of the format. A range of cells is kept by its corners, so that it survives Undo. */
export type ContentsTarget = CellTarget | { kind: 'column'; index: number } | { kind: 'row'; index: number } | { kind: 'band'; band: GridBand };

export function cellTarget({ band, col, row }: GridCell, from?: ContentsTarget): CellTarget {
	const focus = { col, row };
	return { kind: 'cell', band, anchor: from?.kind === 'cell' && from.band === band ? from.anchor : focus, focus };
}

export const targetCells = (format: GridFormat, target: ContentsTarget) =>
	target.kind === 'cell' ? cellsInRect(format, target.band, target.anchor, target.focus) : [];

const labelWidths = [62, 48];
const headerHeight = 22;
const left = labelWidths[0] + labelWidths[1];
const top = headerHeight * 2;
const margin = 32;
const limits = { column: 20, row: 16 };
const sum = (sizes: number[]) => sizes.reduce((total, size) => total + size, 0);

/** A text input over a tab or a cell. Enter and blur save once, Esc cancels. `commit` returns false to keep the input open. */
export function InlineInput({ label, value, commit, close }: {
	label: string;
	value: string;
	commit: (value: string) => boolean;
	close: (byKey: boolean) => void;
}) {
	const [draft, setDraft] = useState(value);
	const done = useRef(false);
	function finish(save: boolean, byKey: boolean) {
		if (done.current || (save && draft !== value && !commit(draft) && byKey)) {
			return;
		}
		done.current = true;
		close(byKey);
	}
	return (
		<input type="text" className="gce-inline" autoFocus spellCheck={false} aria-label={label} value={draft}
			onChange={event => setDraft(event.target.value)} onFocus={event => event.currentTarget.select()} onBlur={() => finish(true, false)}
			onKeyDown={event => {
				event.stopPropagation();
				if (event.key === 'Escape') {
					event.preventDefault();
					finish(false, true);
				} else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
					event.preventDefault();
					finish(true, true);
				}
			}} />
	);
}

/** Runs of neighbouring columns in the same band. */
function columnGroups(columns: GridColumn[]) {
	const groups: { band: string; count: number }[] = [];
	for (const { band } of columns) {
		if (groups.at(-1)?.band === band) {
			groups.at(-1)!.count++;
		} else {
			groups.push({ band, count: 1 });
		}
	}
	return groups;
}

const cellsInOrder = (format: GridFormat) => gridBands.flatMap(band =>
	[...format.bands[band]].sort((a, b) => a.row - b.row || a.col - b.col));

/** The cell beside another one. Up and down go on into the next band. */
function neighbour(format: GridFormat, cell: GridCell, dx: number, dy: number): GridCell | undefined {
	if (dx) {
		return findCellAt(format, cell.band, dx > 0 ? cell.col + cell.colspan : cell.col - 1, cell.row);
	}
	const row = dy > 0 ? cell.row + cell.rowspan : cell.row - 1;
	const inside = findCellAt(format, cell.band, cell.col, row);
	if (inside) {
		return inside;
	}
	const bands = gridBands.filter(band => bandRows(format, band).length);
	const next = bands[bands.indexOf(cell.band) + dy];
	return next && findCellAt(format, next, cell.col, dy > 0 ? 0 : bandRows(format, next).length - 1);
}

const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

interface Resizing { axis: 'column' | 'row'; index: number; start: number; from: number; size: number; pointer: number }

/** Draws one format like Studio: numbered headers around the cells, and the size of the Grid as a red line. */
export function GridContentsCanvas({ format, target, gridWidth, gridHeight, handle, select, resize, writeText, openMenu }: {
	format: GridFormat;
	target?: ContentsTarget;
	gridWidth: number;
	gridHeight: number;
	/** Gives the window the element that keeps the focus. */
	handle: Ref<HTMLDivElement>;
	select: (target?: ContentsTarget) => void;
	resize: (axis: 'column' | 'row', index: number, size: number) => void;
	writeText: (cells: GridCell[], text: string) => void;
	openMenu: (place: { x: number; y: number }) => void;
}) {
	const root = useRef<HTMLDivElement>(null);
	useImperativeHandle(handle, () => root.current!);
	const [resizing, setResizing] = useState<Resizing>();
	const [editing, setEditing] = useState<Place & { band: GridBand }>();
	/** Set while the pointer selects a range. */
	const dragging = useRef(false);
	const cells = target ? targetCells(format, target) : [];
	const [primary] = cells;
	const focused = target?.kind === 'cell' ? findCellAt(format, target.band, target.focus.col, target.focus.row) : undefined;
	const place = focused && [focused.band, focused.row, focused.col].join();
	useEffect(() => {
		root.current?.querySelector('[data-focused]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [place]);

	const sizeOf = (axis: 'column' | 'row', { index, size }: { index: number; size: number }) =>
		resizing?.axis === axis && resizing.index === index ? resizing.size : size;
	const widths = format.columns.map(column => sizeOf('column', column));
	const width = sum(widths);
	const height = sum(format.rows.map(row => sizeOf('row', row)));

	function edit(cell?: GridCell) {
		if (cell && /[\r\n]/.test(cell.attrs.text ?? '')) {
			// A single-line input would drop the line breaks.
			notify('줄바꿈이 있는 값은 Design Source에서 수정해 주세요.', true);
		} else if (cell) {
			setEditing({ band: cell.band, col: cell.col, row: cell.row });
		}
	}

	/** The cell under an event target. */
	function cellAt(node: EventTarget | Element | null) {
		const td = node instanceof Element ? node.closest<HTMLElement>('td[data-col]') : undefined;
		return td && root.current?.contains(td) ? findCellAt(format, td.dataset.band as GridBand, Number(td.dataset.col), Number(td.dataset.row)) : undefined;
	}

	/** The column, row or band whose header is under an event target. */
	function headerAt(node: EventTarget): ContentsTarget | undefined {
		const data = node instanceof Element ? node.closest<HTMLElement>('th[data-kind]')?.dataset : undefined;
		return data && (data.kind === 'band' ? { kind: 'band', band: data.band as GridBand } : { kind: data.kind as 'column' | 'row', index: Number(data.index) });
	}

	function press(event: PointerEvent<HTMLDivElement>) {
		if (event.target instanceof HTMLInputElement) {
			return;
		}
		// Saves the value that is being typed before the selection moves on.
		event.currentTarget.focus({ preventScroll: true });
		dragging.current = false;
		if (event.button !== 0 || (event.target as Element).closest('[data-grip]')) {
			return;
		}
		const cell = cellAt(event.target);
		if (cell) {
			dragging.current = true;
			select(cellTarget(cell, event.shiftKey ? target : undefined));
		} else {
			const header = headerAt(event.target);
			if (header) {
				select(header);
			}
		}
	}

	function drag(event: PointerEvent<HTMLDivElement>) {
		if (!dragging.current) {
			return;
		}
		if (!(event.buttons & 1)) {
			dragging.current = false;
			return;
		}
		const cell = cellAt(document.elementFromPoint(event.clientX, event.clientY));
		if (cell && target?.kind === 'cell' && cell.band === target.band && (cell.col !== target.focus.col || cell.row !== target.focus.row)) {
			select(cellTarget(cell, target));
		}
	}

	function onKey(event: KeyboardEvent<HTMLDivElement>) {
		const { key, shiftKey } = event;
		if (event.ctrlKey || event.metaKey || event.altKey || (event.target !== event.currentTarget)) {
			return;
		}
		if (resizing && key === 'Escape') {
			setResizing(undefined);
		} else if (key in arrows || key === 'Tab') {
			const all = cellsInOrder(format);
			const next = !focused ? all[0] : key === 'Tab' ? all[all.indexOf(focused) + (shiftKey ? -1 : 1)] : neighbour(format, focused, ...arrows[key]);
			if (key === 'Tab' && !next) {
				// Past the last cell the focus leaves the canvas.
				return;
			}
			if (next && (!shiftKey || key === 'Tab' || !target || next.band === focused?.band)) {
				select(cellTarget(next, shiftKey && key !== 'Tab' ? target : undefined));
			}
		} else if ((key === 'Enter' || key === 'F2') && cells.length === 1) {
			edit(primary);
		} else if (key === 'Delete' && cells.length) {
			writeText(cells, '');
		} else {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
	}

	/** The edge of a header that changes the size of its column or row. */
	function grip(axis: 'column' | 'row', index: number, size: number) {
		const at = (event: PointerEvent) => axis === 'column' ? event.clientX : event.clientY;
		/** The drag at the pointer. The last move can still wait to be drawn when the pointer goes up. */
		const dragAt = (event: PointerEvent) => resizing?.pointer === event.pointerId
			? { ...resizing, size: Math.max(Math.min(resizing.from, limits[axis]), Math.round(resizing.from + at(event) - resizing.start)) } : undefined;
		return (
			<span className={'gce-grip gce-grip-' + axis} data-grip={axis + index} title="끌어서 크기를 바꿉니다."
				onPointerDown={event => {
					if (event.button === 0) {
						select({ kind: axis, index });
						setResizing({ axis, index, start: at(event), from: size, size, pointer: event.pointerId });
						capturePointer(event);
					}
				}}
				onPointerMove={event => {
					const drag = dragAt(event);
					if (drag) {
						setResizing(drag);
					}
				}}
				onPointerUp={event => {
					const drag = dragAt(event);
					setResizing(undefined);
					if (drag && drag.size !== drag.from) {
						resize(axis, index, drag.size);
					}
				}}
				onPointerCancel={() => setResizing(undefined)} onLostPointerCapture={() => setResizing(undefined)} />
		);
	}

	function body(band: GridBand) {
		const rows = bandRows(format, band);
		return rows.length > 0 && (
			<tbody key={band} data-band={band}>
				{bandSlots(format, band).map((slots, bandRow) => {
					const row = rows[bandRow];
					const size = sizeOf('row', row);
					return (
						<tr key={bandRow} style={{ height: size }}>
							{bandRow === 0 && (
								<th className="gce-band" rowSpan={rows.length} data-kind="band" data-band={band}
									aria-selected={target?.kind === 'band' && target.band === band}><span>{band}</span></th>
							)}
							<th className="gce-row" data-kind="row" data-index={row.index} title={`row${row.index} · ${size}`}
								aria-selected={target?.kind === 'row' && target.index === row.index}>
								<span style={{ maxHeight: Math.max(0, size - 1) }}>row{row.index}</span>{grip('row', row.index, row.size)}
							</th>
							{slots.map(({ cell, col, colSpan, rowSpan }) => {
								if (!cell) {
									return <td key={col} className="gce-empty" colSpan={colSpan} rowSpan={rowSpan} />;
								}
								const inner = sum(rows.slice(bandRow, bandRow + rowSpan).map(item => sizeOf('row', item)));
								const open = editing?.band === band && editing.col === cell.col && editing.row === cell.row;
								return (
									<td key={col} colSpan={colSpan} rowSpan={rowSpan} data-band={band} data-col={cell.col} data-row={cell.row}
										data-selected={cells.includes(cell) || undefined} data-primary={cell === primary || undefined} data-focused={cell === focused || undefined}
										title={`${band} (${cell.row}, ${cell.col})`} style={cellStyle(cell)}>
										{open ? (
											<InlineInput label="셀 text" value={cell.attrs.text ?? ''} commit={text => {
												writeText([cell], text);
												return true;
											}} close={byKey => {
												setEditing(undefined);
												if (byKey) {
													root.current?.focus({ preventScroll: true });
												}
											}} />
										) : <CellText cell={cell} height={inner} />}
									</td>
								);
							})}
						</tr>
					);
				})}
			</tbody>
		);
	}

	return (
		<div ref={root} className="gce-canvas" tabIndex={0} role="application" aria-label="Grid 캔버스" data-resizing={resizing?.axis}
			onPointerDown={press} onPointerMove={drag} onKeyDown={onKey}
			onPointerUp={() => dragging.current = false} onPointerCancel={() => dragging.current = false}
			onDoubleClick={event => edit(cellAt(event.target))}
			onContextMenu={event => {
				if (event.target instanceof HTMLInputElement) {
					return;
				}
				event.preventDefault();
				const cell = cellAt(event.target);
				if (!cell || !cells.includes(cell)) {
					select(cell ? cellTarget(cell) : headerAt(event.target));
				}
				openMenu({ x: event.clientX, y: event.clientY });
			}}>
			<div className="gce-sheet" style={{ width: left + Math.max(width, gridWidth) + margin, height: top + Math.max(height, gridHeight) + margin }}>
				<table style={{ width: left + width }}>
					<colgroup>{[...labelWidths, ...widths].map((size, index) => <col key={index} style={{ width: size }} />)}</colgroup>
					<thead>
						<tr>
							<th className="gce-corner" colSpan={2} rowSpan={2} />
							{columnGroups(format.columns).map(({ band, count }, index) => <th key={index} className="gce-group" colSpan={count}><span>{band}</span></th>)}
						</tr>
						<tr>
							{format.columns.map((column, index) => (
								<th key={index} className="gce-column" data-kind="column" data-index={index} title={`col${index} · ${widths[index]}`}
									aria-selected={target?.kind === 'column' && target.index === index}>
									<span>col{index}</span>{grip('column', index, column.size)}
								</th>
							))}
						</tr>
					</thead>
					{gridBands.map(body)}
				</table>
				<div className="gce-size" title="Grid 크기" style={{ left, top, width: gridWidth, height: gridHeight }} />
			</div>
		</div>
	);
}

function cellStyle({ attrs }: GridCell): CSSProperties {
	return { textAlign: (attrs.textAlign || undefined) as CSSProperties['textAlign'], color: attrs.color || undefined, background: attrs.background || undefined };
}

/** The text of the source, with how the cell shows and edits it. */
function CellText({ cell: { attrs, hasSubcell }, height }: { cell: GridCell; height: number }) {
	const { text = '', expr, displaytype = '', edittype = '' } = attrs;
	const kind = [displaytype, edittype].filter(type => type && type !== 'normal' && type !== 'none').map(type => type.replace(/control$/, ''));
	return (
		<div className="gce-text" style={{ maxHeight: Math.max(0, height - 1) }}>
			<span className={text.startsWith('bind:') ? 'gce-bind' : undefined}>{text || (expr && 'expr:' + expr)}</span>
			{(kind.length > 0 || hasSubcell) && <small>{[...new Set(kind), ...hasSubcell ? ['sub'] : []].join(' · ')}</small>}
		</div>
	);
}
