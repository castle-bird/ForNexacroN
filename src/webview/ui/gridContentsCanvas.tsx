import { useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from 'react';
import {
	bandRows, findCellAt, gridBands, type GridBand, type GridCell, type GridColumn, type GridFormat,
} from '../../core/gridModel';
import { bandSlots, type GridSlot } from '../design/gridCellTools';
import { notify } from '../store';
import { CellText, cellStyle, InlineInput } from './gridContentsCell';
import {
	axisRange, axisTarget, axisToggle, cellTarget, isAxis, targetCells, targetColumns, targetRows, type Axis, type AxisTarget, type ContentsTarget, type Place,
} from './gridContentsTarget';
import { capturePointer } from './pointerCapture';

const labelWidths = [62, 48];
const headerHeight = 22;
const left = labelWidths[0] + labelWidths[1];
const top = headerHeight * 2;
const limits = { column: 20, row: 16 };
const sum = (sizes: number[]) => sizes.reduce((total, size) => total + size, 0);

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

/** A range that the pointer selects. Headers are found on the line where the drag began, so that it can leave them. */
type Dragging = { kind: 'cell' } | { kind: Axis; x: number; y: number; over: number; kept: number[] };

interface Resizing { axis: Axis; index: number; start: number; from: number; size: number; pointer: number }

/** Draws one format like Studio: numbered headers around the cells, and the size of the Grid as a red line. */
export function GridContentsCanvas({ format, target, gridWidth, gridHeight, handle, select, resize, writeText, openMenu }: {
	format: GridFormat;
	target?: ContentsTarget;
	gridWidth: number;
	gridHeight: number;
	/** Gives the window the element that keeps the focus. */
	handle: Ref<HTMLDivElement>;
	select: (target?: ContentsTarget) => void;
	resize: (axis: Axis, index: number, size: number) => void;
	writeText: (cells: GridCell[], text: string) => void;
	openMenu: (place: { x: number; y: number }) => void;
}) {
	const root = useRef<HTMLDivElement>(null);
	useImperativeHandle(handle, () => root.current!);
	const [resizing, setResizing] = useState<Resizing>();
	const [editing, setEditing] = useState<Place & { band: GridBand }>();
	const dragging = useRef<Dragging>(undefined);
	const cells = target ? targetCells(format, target) : [];
	const [primary] = cells;
	const focused = target?.kind === 'cell' ? findCellAt(format, target.band, target.focus.col, target.focus.row) : undefined;
	const chosenColumns = targetColumns(format, target);
	const chosenRows = targetRows(format, target);
	/** A new row can be below what the window shows. Several rows are picked by hand, so they are in view. */
	const place = focused ? [focused.band, focused.row, focused.col].join() : chosenRows.length === 1 ? [chosenRows[0].band, chosenRows[0].bandRow].join() : '';
	useEffect(() => {
		if (!place) {
			return;
		}
		root.current?.querySelector('[data-focused], .gce-row[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [place]);

	const sizeOf = (axis: Axis, { index, size }: { index: number; size: number }) =>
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
	function headerAt(node: EventTarget | null): ContentsTarget | undefined {
		const data = node instanceof Element ? node.closest<HTMLElement>('th[data-kind]')?.dataset : undefined;
		return data && (data.kind === 'band' ? { kind: 'band', band: data.band as GridBand } : axisTarget(data.kind as Axis, Number(data.index)));
	}

	function pressHeader(event: PointerEvent<HTMLDivElement>, { kind, anchor: index }: AxisTarget) {
		const toggle = event.ctrlKey || event.metaKey;
		const next = event.shiftKey ? axisRange(kind, target?.kind === kind ? (target as AxisTarget).anchor : index, index)
			: toggle ? axisToggle(kind, index, target) : axisTarget(kind, index);
		select(next);
		if (next?.indices.includes(index)) {
			dragging.current = { kind, x: event.clientX, y: event.clientY, over: index, kept: toggle && !event.shiftKey ? next.indices : [] };
		}
	}

	function press(event: PointerEvent<HTMLDivElement>) {
		if (event.target instanceof HTMLInputElement) {
			return;
		}
		// Saves the value that is being typed before the selection moves on.
		event.currentTarget.focus({ preventScroll: true });
		dragging.current = undefined;
		if (event.button !== 0 || (event.target as Element).closest('[data-grip]')) {
			return;
		}
		const cell = cellAt(event.target);
		if (cell) {
			dragging.current = { kind: 'cell' };
			select(cellTarget(cell, event.shiftKey ? target : undefined));
		} else {
			const header = headerAt(event.target);
			if (isAxis(header)) {
				pressHeader(event, header);
			} else if (header) {
				select(header);
			}
		}
	}

	function drag(event: PointerEvent<HTMLDivElement>) {
		const from = dragging.current;
		if (!from) {
			return;
		}
		if (!(event.buttons & 1)) {
			dragging.current = undefined;
			return;
		}
		if (from.kind !== 'cell') {
			const header = headerAt(from.kind === 'column' ? document.elementFromPoint(event.clientX, from.y) : document.elementFromPoint(from.x, event.clientY));
			if (isAxis(header) && isAxis(target) && header.kind === from.kind && target.kind === from.kind && header.anchor !== from.over) {
				from.over = header.anchor;
				select(axisRange(from.kind, target.anchor, header.anchor, from.kept));
			}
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
	function grip(axis: Axis, index: number, size: number) {
		const at = (event: PointerEvent) => axis === 'column' ? event.clientX : event.clientY;
		/** The drag at the pointer. The last move can still wait to be drawn when the pointer goes up. */
		const dragAt = (event: PointerEvent) => resizing?.pointer === event.pointerId
			? { ...resizing, size: Math.max(Math.min(resizing.from, limits[axis]), Math.round(resizing.from + at(event) - resizing.start)) } : undefined;
		return (
			<span className={'gce-grip gce-grip-' + axis} data-grip={axis + index} title="끌어서 크기를 바꿉니다."
				onPointerDown={event => {
					if (event.button === 0) {
						select(axisTarget(axis, index));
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

	/** Marks the cells of the selected columns, rows or band. A merged cell belongs to every column and row that it covers. */
	function marks(band: GridBand, bandRow: number, { col, colSpan, rowSpan }: GridSlot) {
		const inColumn = chosenColumns.some(({ index }) => col <= index && index < col + colSpan);
		const inRow = chosenRows.some(row => row.band === band && bandRow <= row.bandRow && row.bandRow < bandRow + rowSpan);
		return { 'data-axis-selected': inColumn || inRow || undefined, 'data-band-selected': (target?.kind === 'band' && target.band === band) || undefined };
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
								aria-selected={chosenRows.includes(row)}>
								<span style={{ maxHeight: Math.max(0, size - 1) }}>row{row.index}</span>{grip('row', row.index, row.size)}
							</th>
							{slots.map(slot => {
								const { cell, col, colSpan, rowSpan } = slot;
								if (!cell) {
									return <td key={col} className="gce-empty" colSpan={colSpan} rowSpan={rowSpan} {...marks(band, bandRow, slot)} />;
								}
								const inner = sum(rows.slice(bandRow, bandRow + rowSpan).map(item => sizeOf('row', item)));
								const open = editing?.band === band && editing.col === cell.col && editing.row === cell.row;
								return (
									<td key={col} colSpan={colSpan} rowSpan={rowSpan} data-band={band} data-col={cell.col} data-row={cell.row} {...marks(band, bandRow, slot)}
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
			onPointerUp={() => dragging.current = undefined} onPointerCancel={() => dragging.current = undefined}
			onDoubleClick={event => edit(cellAt(event.target))}
			onContextMenu={event => {
				if (event.target instanceof HTMLInputElement) {
					return;
				}
				event.preventDefault();
				const cell = cellAt(event.target);
				const header = headerAt(event.target);
				// The menu works on the whole selection when it opens on a part of it.
				const inside = cell ? cells.includes(cell) : isAxis(header) && isAxis(target) && header.kind === target.kind && target.indices.includes(header.anchor);
				if (!inside) {
					select(cell ? cellTarget(cell) : header);
				}
				openMenu({ x: event.clientX, y: event.clientY });
			}}>
			<div className="gce-sheet" style={{ width: left + Math.max(width, gridWidth), height: top + Math.max(height, gridHeight) }}>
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
									aria-selected={chosenColumns.includes(column)}>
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
