import { useMemo, type CSSProperties } from 'react';
import { bandRows, parseGridModel, resolveFormat, type GridBand, type GridCell, type GridFormat } from '../../core/gridModel';
import type { GridCellRef } from '../store';
import { indices, type Component } from './components';
import { useDesign } from './designContext';
import { bandSlots, samePlace, type GridSlot } from './gridCellTools';

/** Width of a column while its edge is dragged. */
export interface ColumnPreview {
	gridKey: string;
	colIndex: number;
	width: number;
}

/** What the pointer is doing inside a Grid. */
export interface GridOverlay {
	resizing?: ColumnPreview;
	/** Cell that a dragged Dataset column would be written to. */
	overCell?: GridCellRef;
}

const mainSections = [['thead', 'head'], ['tbody', 'body']] as const;

/** Draws the format that is being edited, with the exact sizes of the source. */
export function GridBody({ item, resizing, overCell }: { item: Component } & GridOverlay) {
	const { xml, gridFormats, gridCells, selected } = useDesign();
	const { element, key } = item;
	const model = useMemo(() => parseGridModel(xml, indices(element)), [xml, element]);
	const format = model && resolveFormat(model, gridFormats[key]);
	if (!format) {
		return null;
	}
	const rawWidths = format.columns.map(({ index, size }) => resizing?.gridKey === key && resizing.colIndex === index ? resizing.width : size);
	const rawTotal = rawWidths.reduce((sum, width) => sum + width, 0);
	const available = Math.max(0, item.rect.width - 2);
	const autofit = (item.attrs.autofittype === 'col' || item.attrs.autofittype === 'colrow') && resizing?.gridKey !== key && rawTotal > 0 && available > 0;
	const widths = autofit ? rawWidths.map(width => width * available / rawTotal) : rawWidths;
	const totalWidth = autofit ? available : rawTotal;
	const mine = (ref: GridCellRef) => ref.gridKey === key && ref.formatId === format.id;
	const chosen = gridCells.filter(mine);
	const over = overCell && mine(overCell) ? overCell : undefined;
	const colgroup = <colgroup>{widths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>;
	const hasMain = mainSections.some(([, band]) => bandRows(format, band).length > 0);
	const hasSummary = bandRows(format, 'summary').length > 0;
	return (
		<div className="grid-scroll" data-picking={(selected.length === 1 && selected[0] === key) || undefined}>
			{hasMain && (
				<table style={{ width: totalWidth }}>
					{colgroup}
					{mainSections.map(([Section, band]) => bandRows(format, band).length > 0 && (
						<Section key={band}>
							<BandRows format={format} band={band} chosen={chosen} over={over} />
						</Section>
					))}
				</table>
			)}
			{hasSummary && (
				<table className="grid-summary" style={{ width: totalWidth }}>
					{colgroup}
					<tfoot>
						<BandRows format={format} band="summary" chosen={chosen} over={over} />
					</tfoot>
				</table>
			)}
		</div>
	);
}

function BandRows({ format, band, chosen, over }: { format: GridFormat; band: GridBand; chosen: GridCellRef[]; over?: GridCellRef }) {
	const rows = bandRows(format, band);
	return bandSlots(format, band).map((slots, row) => (
		<tr key={row} style={{ height: rows[row].size }}>
			{slots.map(slot => {
				const { cell, col, colSpan, rowSpan } = slot;
				const shape = { colSpan, rowSpan, ...columnBands(format, slot) };
				if (!cell) {
					return <td key={col} className="grid-empty-slot" {...shape} />;
				}
				const height = rows.slice(row, row + rowSpan).reduce((sum, { size }) => sum + size, 0);
				return (
					<td key={col} {...shape} style={cellStyle(cell)}
						data-grid-cell="true" data-band={band} data-col={cell.col} data-row={cell.row} data-col-end={col + colSpan - 1}
						data-cell-selected={chosen.some(ref => samePlace(ref, cell)) || undefined}
						data-cell-primary={(chosen.length > 0 && samePlace(chosen[0], cell)) || undefined}
						data-cell-drop={(over && samePlace(over, cell)) || undefined}
						data-subcell={cell.hasSubcell || undefined} data-displaytype={cell.attrs.displaytype}>
						<CellBody cell={cell} height={height} />
					</td>
				);
			})}
		</tr>
	));
}

/** Marks where the fixed columns on the left end and the ones on the right begin. */
function columnBands({ columns }: GridFormat, { col, colSpan }: GridSlot) {
	const end = col + colSpan - 1;
	return {
		'data-col-band-end': columns[end].band === 'left' && columns[end + 1]?.band !== 'left' ? 'left' : undefined,
		'data-col-band-start': columns[col].band === 'right' && columns[col - 1]?.band !== 'right' ? 'right' : undefined,
	};
}

function cellStyle({ attrs }: GridCell): CSSProperties {
	const get = (name: string) => attrs[name] || undefined;
	return {
		textAlign: get('textAlign') as CSSProperties['textAlign'], verticalAlign: get('verticalAlign'),
		color: get('color'), background: get('background'), font: get('font'),
	};
}

function CellBody({ cell: { attrs, hasSubcell }, height }: { cell: GridCell; height: number }) {
	const { text, expr, displaytype } = attrs;
	return (
		<>
			{/* The text must not stretch a row that is lower than one line. */}
			<div className="grid-cell" style={{ maxHeight: Math.max(0, height - 1) }}>
				{displaytype === 'checkboxcontrol' && <i className="grid-check" />}
				{displaytype === 'radioitemcontrol' && <i className="grid-radio" />}
				{displaytype === 'treeitemcontrol' && <i className="grid-tree">▸</i>}
				{text?.startsWith('bind:') ? <span className="grid-bind-text">{text.slice(5)}</span>
					: text || (expr ? <span className="grid-expr-text">fx {expr}</span> : '\u00a0')}
			</div>
			{(displaytype === 'combocontrol' || displaytype === 'calendarcontrol') && <span className="grid-drop-mark">▾</span>}
			{hasSubcell && <em className="grid-subcell-badge">sub</em>}
		</>
	);
}
