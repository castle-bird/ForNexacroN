import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { cellPositionAttributes, type GridBand, type GridCell, type GridCellPos } from '../../core/gridModel';
import type { MetaEnumValue, MetaObject } from '../../core/metainfoTypes';
import type { DatasetSummary } from '../../core/protocol';
import { parseTsv } from '../../core/tsv';
import { isEditableProperty } from '../design/propertyModel';
import { ComboInput } from './combo';
import { edgeSpeed } from './edgeScroll';
import { capturePointer } from './pointerCapture';

const labels = { head: 'Head', body: 'Body', summary: 'Summary' };
export const cellKey = ({ band, row, col }: GridCellPos) => `${band}:${row}:${col}`;
const singleLine = (value: string) => value.replace(/[\r\n]/g, '');
const tsvField = (value: string) => /["\t\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
export type GridCellDraft = Map<string, Map<string, string>>;
type Point = { cell: string; attr: string };
type Drag = { id: number; wrap: HTMLDivElement; anchor: Point; x: number; y: number; frame?: number; captured?: boolean };
const same = (a: Point, b: Point) => a.cell === b.cell && a.attr === b.attr;

function cellAt(target: EventTarget, wrap: HTMLDivElement) {
	const td = target instanceof Element ? target.closest<HTMLTableCellElement>('td[data-attr]') : null;
	return td && wrap.contains(td) ? { cell: td.dataset.cell!, attr: td.dataset.attr! } : undefined;
}

function bodyBox(wrap: HTMLDivElement) {
	const { left, top } = wrap.getBoundingClientRect();
	return {
		left: left + (wrap.querySelector('th')?.offsetWidth ?? 0),
		top: top + (wrap.querySelector('thead')?.offsetHeight ?? 0),
		right: left + wrap.clientWidth, bottom: top + wrap.clientHeight,
	};
}

function cellUnder({ x, y, wrap }: Drag) {
	const { left, top, right, bottom } = bodyBox(wrap);
	// 첫 셀의 자동완성 목록이 아래 셀을 덮고 있을 수 있어 그 밑까지 찾는다.
	const under = document.elementsFromPoint(Math.max(left + 1, Math.min(right - 1, x)), Math.max(top + 1, Math.min(bottom - 1, y)));
	return under.map(el => cellAt(el, wrap)).find(Boolean);
}

export function attrValue(cell: GridCell, name: string) {
	return Object.hasOwn(cell.attrs, name) ? cell.attrs[name] : undefined;
}

export interface GridCellsTableProps {
	cellMeta?: MetaObject;
	enums?: Record<string, MetaEnumValue[]>;
	datasets: readonly DatasetSummary[];
	band: GridBand; cells: readonly GridCell[]; all: boolean; draft: GridCellDraft; binddataset: string;
	change: (draft: GridCellDraft, key?: string) => void; endTyping: () => void;
}

export function GridCellsTable({ band, cells, all, draft, binddataset, cellMeta, enums, datasets, change, endTyping }: GridCellsTableProps) {
	const sorted = [...cells].sort((a, b) => a.row - b.row || a.col - b.col);
	const properties = new Map(cellMeta?.properties.map(prop => [prop.name, prop]));
	const attrs = new Set(sorted.flatMap(cell => Object.keys(cell.attrs)));
	if (all) {
		for (const prop of properties.values()) {
			if (isEditableProperty(prop)) { attrs.add(prop.name); }
		}
	}
	const names = ['text', ...[...attrs].filter(name => name !== 'text' && !cellPositionAttributes.includes(name)).sort()];
	const boundDs = datasets.find(ds => ds.id === binddataset);
	const valueOf = (cell: GridCell, name: string) => draft.get(cellKey(cell))?.get(name) ?? attrValue(cell, name) ?? '';
	const optionsOf = (cell: GridCell, name: string) => {
		if (name === 'text' && band === 'body' && boundDs) { return boundDs.columns.map(col => `bind:${col}`); }
		if (name === 'combodataset') { return datasets.map(ds => ds.id); }
		if (name === 'combocodecol' || name === 'combodatacol') {
			const ds = datasets.find(item => item.id === valueOf(cell, 'combodataset'));
			if (ds) { return ds.columns; }
		}
		const prop = properties.get(name);
		if (prop?.edittype === 'Boolean') { return ['true', 'false']; }
		return prop?.enuminfo ? enums?.[prop.enuminfo]?.map(option => option.name) : undefined;
	};
	const [selection, setSelection] = useState<{ anchor: Point; focus: Point }>();
	const wrap = useRef<HTMLDivElement>(null);
	const drag = useRef<Drag>(undefined);
	const stopDrag = (event?: { pointerId: number }) => {
		const d = drag.current;
		if (!d || (event && d.id !== event.pointerId)) { return; }
		drag.current = undefined;
		if (d.frame !== undefined) { cancelAnimationFrame(d.frame); }
		if (d.wrap.hasPointerCapture(d.id)) { d.wrap.releasePointerCapture(d.id); }
	};
	useEffect(() => stopDrag, []);

	const indexOf = (point: Point) => ({ row: sorted.findIndex(cell => cellKey(cell) === point.cell), col: names.indexOf(point.attr) });
	const anchor = selection && indexOf(selection.anchor);
	const focus = selection && indexOf(selection.focus);
	const range = anchor && focus && Math.min(anchor.row, focus.row, anchor.col, focus.col) >= 0 ? {
		top: Math.min(anchor.row, focus.row), left: Math.min(anchor.col, focus.col),
		height: Math.abs(anchor.row - focus.row) + 1, width: Math.abs(anchor.col - focus.col) + 1,
	} : undefined;
	const multi = !!range && (range.height > 1 || range.width > 1);
	const write = (top: number, left: number, rows: string[][], typingKey?: string) => {
		const next = new Map(draft);
		let edited = false;
		rows.slice(0, sorted.length - top).forEach((row, r) => {
			const cell = sorted[top + r], key = cellKey(cell);
			const values = new Map(next.get(key));
			row.slice(0, names.length - left).forEach((raw, c) => {
				const name = names[left + c], value = singleLine(raw);
				if (value !== valueOf(cell, name) || (value === '' && attrValue(cell, name) === '' && !values.has(name))) {
					values.set(name, value);
					edited = true;
				}
			});
			if (values.size) { next.set(key, values); }
		});
		if (edited) { change(next, typingKey); }
	};
	const fillRange = (value: (r: number, c: number) => string) => range ?
		Array.from({ length: range.height }, (_, r) => Array.from({ length: range.width }, (_, c) => value(r, c))) : [];
	const clear = () => { if (range) { write(range.top, range.left, fillRange(() => '')); } };

	useEffect(() => {
		// VS Code의 클립보드 명령은 포커스 대신 body로 이벤트를 보낼 수 있다.
		const clipboard = (e: ClipboardEvent) => {
			const el = wrap.current, data = e.clipboardData;
			if (e.defaultPrevented || !el?.contains(document.activeElement) || !data || !range) { return; }
			if (e.type === 'paste') {
				const text = data.getData('text/plain');
				if (!text && !data.types.includes('text/plain')) { return; }
				const rows = parseTsv(text);
				const height = rows.length, width = Math.max(0, ...rows.map(row => row.length));
				if (!multi && width <= 1 && height <= 1 && document.activeElement instanceof HTMLInputElement) { return; }
				if (!height) { clear(); }
				else {
					const tile = range.height % height === 0 && range.width % width === 0;
					write(range.top, range.left, tile ? fillRange((r, c) => rows[r % height][c % width] ?? '') : rows);
				}
			} else {
				if (!multi && document.activeElement !== el) { return; }
				data.setData('text/plain', fillRange((r, c) => tsvField(valueOf(sorted[range.top + r], names[range.left + c])))
					.map(row => row.join('\t')).join('\n'));
				if (e.type === 'cut') { clear(); }
			}
			e.preventDefault();
		};
		const types = ['copy', 'cut', 'paste'] as const;
		types.forEach(type => document.addEventListener(type, clipboard));
		return () => types.forEach(type => document.removeEventListener(type, clipboard));
	});

	const selectRange = (el: HTMLDivElement, from: Point, to: Point) => {
		setSelection(current => current && same(current.anchor, from) && same(current.focus, to) ? current : { anchor: from, focus: to });
		if (!same(from, to)) {
			document.getSelection()?.removeAllRanges();
			el.focus({ preventScroll: true });
		}
	};
	const autoScroll = () => {
		const d = drag.current;
		if (!d) { return; }
		d.frame = undefined;
		const { left, top, right, bottom } = bodyBox(d.wrap), edge = 24;
		const { scrollLeft, scrollTop } = d.wrap;
		d.wrap.scrollBy(edgeSpeed(left + edge - d.x, d.x - right + edge), edgeSpeed(top + edge - d.y, d.y - bottom + edge));
		if (d.wrap.scrollLeft === scrollLeft && d.wrap.scrollTop === scrollTop) { return; }
		const point = cellUnder(d);
		if (point) { selectRange(d.wrap, d.anchor, point); }
		d.frame = requestAnimationFrame(autoScroll);
	};
	const dragTo = (e: PointerEvent<HTMLDivElement>) => {
		const d = drag.current;
		if (!d || e.pointerId !== d.id) { return; }
		if (!(e.buttons & 1)) { stopDrag(e); return; }
		d.x = e.clientX;
		d.y = e.clientY;
		const point = cellUnder(d);
		if (!d.captured && ((point && !same(d.anchor, point)) || e.type === 'pointerleave')) {
			d.captured = true;
			capturePointer(e);
		}
		if (!d.captured) { return; }
		if (point) { selectRange(d.wrap, d.anchor, point); }
		d.frame ??= requestAnimationFrame(autoScroll);
	};
	if (!sorted.length) { return <p className="table-empty">셀이 없습니다.</p>; }
	return <div className="data-editor-table-wrap" ref={wrap} tabIndex={-1}
		onPointerDown={e => {
			const point = cellAt(e.target, e.currentTarget);
			if (!point || e.button !== 0) { return; }
			stopDrag();
			endTyping();
			if (e.shiftKey && selection && range) {
				e.preventDefault();
				selectRange(e.currentTarget, selection.anchor, point);
				return;
			}
			drag.current = { id: e.pointerId, wrap: e.currentTarget, anchor: point, x: e.clientX, y: e.clientY };
			setSelection({ anchor: point, focus: point });
			if (e.target instanceof HTMLTableCellElement) { e.target.querySelector('input')?.focus(); }
		}}
		onPointerMove={dragTo} onPointerLeave={dragTo} onPointerUp={stopDrag} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}
		onDragStart={e => { if (drag.current) { e.preventDefault(); } }}
		onFocus={e => {
			const point = cellAt(e.target, e.currentTarget);
			if (point && !drag.current) { setSelection({ anchor: point, focus: point }); }
		}}
		onKeyDown={e => {
			if (multi && e.target === e.currentTarget && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); clear(); }
		}}>
		<table style={{ width: 104 + names.length * 120 }}>
			<colgroup><col style={{ width: 104 }} />{names.map(name => <col key={name} style={{ width: 120 }} />)}</colgroup>
			<thead><tr><th scope="col">행,열</th>{names.map(name => <th scope="col" key={name} title={name}>{name}</th>)}</tr></thead>
			<tbody>{sorted.map((cell, r) => <tr key={cellKey(cell)}>
				<td className="grid-cell-pos">{cell.row},{cell.col}
					{(cell.colspan > 1 || cell.rowspan > 1) && <span className="grid-cell-badge">{cell.colspan}×{cell.rowspan}</span>}
					{cell.hasSubcell && <span className="grid-cell-badge">sub</span>}
				</td>
				{names.map((name, c) => {
					const value = valueOf(cell, name), options = optionsOf(cell, name);
					const changed = draft.get(cellKey(cell))?.has(name) && (value || undefined) !== attrValue(cell, name);
					const picked = multi && range && r >= range.top && r < range.top + range.height && c >= range.left && c < range.left + range.width;
					const input = { 'aria-label': `${labels[band]} ${cell.row},${cell.col} ${name}`, value, onBlur: endTyping };
					const type = (v: string) => write(r, c, [[v]], `${cellKey(cell)}:${name}`);
					return <td key={name} data-cell={cellKey(cell)} data-attr={name} className={`${changed ? 'changed' : ''} ${picked ? 'picked' : ''}`}>
						{options ? <ComboInput {...input} options={options} portal onValue={type} onPick={v => write(r, c, [[v]])} />
							: <input {...input} onChange={e => type(e.target.value)} />}
					</td>;
				})}
			</tr>)}</tbody>
		</table>
	</div>;
}
