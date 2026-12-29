// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/dataEditor.tsx).
import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { clsx } from 'clsx';
import { parseTsv } from '../../core/tsv';
import { cellOf, columnsOf, mixedCell, newRow, pasteCells, remove, rowsOf, setCell } from '../design/datasetTools';
import { useDesign } from '../design/designContext';
import { notifyError } from '../store';
import { CellInput } from './datasetCell';

/** Rows drawn at a time. A Dataset with thousands of rows would make every edit slow. */
const page = 100;

/** Lower half of the Dataset window. */
export function DatasetRows({ dataset }: { dataset: Element }) {
	const { xml, apply } = useDesign();
	const [limit, setLimit] = useState(page);
	const [selected, setSelected] = useState(-1);
	/** Cell to focus once its row is drawn. */
	const pending = useRef<string>(undefined);
	const table = useRef<HTMLDivElement>(null);
	// A ConstColumn has one value for all rows.
	const fields = columnsOf(dataset).filter(column => column.tagName === 'Column');
	const rows = rowsOf(dataset);

	function focusCell(cell: string) {
		const input = table.current?.querySelector<HTMLInputElement>(`[data-cell="${cell}"]`);
		input?.focus();
		input?.select();
		return Boolean(input);
	}

	useEffect(() => {
		if (pending.current && focusCell(pending.current)) {
			pending.current = undefined;
		}
	}, [rows.length, limit]);

	function goTo(row: number, column: number) {
		// Past the last column comes the next row, and before the first one the previous row.
		const to = column < 0 ? [row - 1, fields.length - 1] : column >= fields.length ? [row + 1, 0] : [row, column];
		const cell = to.join(':');
		if (to[0] >= limit && to[0] < rows.length) {
			pending.current = cell;
			setLimit(limit + page);
			return true;
		}
		return focusCell(cell);
	}

	/** Adds a row. A value still being typed is written in the same Undo step. */
	function addRow(edits = newRow(xml, dataset)) {
		if (apply(edits)) {
			setLimit(Math.max(limit, rows.length + 1));
			pending.current = rows.length + ':0';
		}
	}

	function removeRow() {
		if (apply(remove(xml, rows[selected]))) {
			setSelected(Math.min(selected, rows.length - 2));
		}
	}

	/**
	 * Pastes cells copied from a spreadsheet, starting at the focused cell, else at the selected row, else below the rows.
	 * The browser pastes a plain value, which can be a part of the cell.
	 */
	function paste(event: ClipboardEvent) {
		const cell = (event.target as Element).closest<HTMLElement>('[data-cell]')?.dataset.cell;
		const text = event.clipboardData.getData('text/plain');
		const values = parseTsv(text);
		if (!fields.length || !values.length || (cell && values[0][0] === text.replace(/\r?\n$/, ''))) {
			return;
		}
		event.preventDefault();
		const [row, column] = cell?.split(':').map(Number) ?? [rows[selected] ? selected : rows.length, 0];
		try {
			const edits = pasteCells(xml, dataset, row, column, values);
			if (edits.length && apply(edits)) {
				setLimit(Math.max(limit, row + values.length));
				setSelected(row);
			}
		} catch (error) {
			notifyError(error, '붙여 넣을 수 없습니다.');
		}
	}

	function cell(row: Element, rowIndex: number, column: Element, index: number) {
		const node = cellOf(row, column.id);
		const value = node?.textContent ?? '';
		const last = rowIndex === rows.length - 1 && index === fields.length - 1;
		return (
			<td key={index}>
				<CellInput label={rowIndex + '행 ' + column.id} data-cell={rowIndex + ':' + index} value={value} locked={mixedCell(node)}
					commit={next => apply(setCell(xml, row, column.id, next))}
					move={(down, right) => goTo(rowIndex + down, index + right)}
					append={last ? next => addRow([...next === value ? [] : setCell(xml, row, column.id, next), ...newRow(xml, dataset)]) : undefined} />
			</td>
		);
	}

	return (
		<div className="data-editor-body dataset-rows" onPaste={paste}>
			<div className="data-editor-tools">
				<span className="dataset-section-title">행 {rows.length}</span>
				<button type="button" className="btn-tool accent" disabled={!fields.length} onClick={() => addRow()}>
					<span className="codicon codicon-add" aria-hidden="true" />행 추가
				</button>
				<button type="button" className="btn-tool" disabled={selected < 0 || selected >= rows.length} aria-label="행 삭제" onClick={removeRow}>
					<span className="codicon codicon-trash" aria-hidden="true" />삭제
				</button>
				<span className="dataset-paste-hint">Enter 아래 · Tab 오른쪽 · Excel 붙여넣기</span>
			</div>
			<div className="data-editor-table-wrap" ref={table}>
				{fields.length > 0 && rows.length > 0 ? (
					<table style={{ minWidth: 44 + fields.length * 120 }}>
						<colgroup>
							<col style={{ width: 44 }} />
							{fields.map((_, index) => <col key={index} />)}
						</colgroup>
						<thead><tr><th>#</th>{fields.map((column, index) => <th key={index} title={column.id}>{column.id}</th>)}</tr></thead>
						<tbody>
							{rows.slice(0, limit).map((row, index) => (
								<tr key={index} className={clsx({ selected: selected === index })} onClick={() => setSelected(index)} onFocus={() => setSelected(index)}>
									<td><button type="button" className="dataset-row-num" aria-label={index + '행 선택'}>{index}</button></td>
									{fields.map((column, at) => cell(row, index, column, at))}
								</tr>
							))}
						</tbody>
					</table>
				) : (
					<p className="table-empty">
						{fields.length ? '행이 없습니다. 행을 추가하거나 Excel에서 복사한 표를 붙여 넣어 주세요.' : '컬럼을 추가하면 행 데이터를 입력할 수 있습니다.'}
					</p>
				)}
			</div>
			{rows.length > limit && (
				<div className="dataset-more">
					<button type="button" className="btn-tool accent" onClick={() => setLimit(limit + page)}>
						나머지 {rows.length - limit}행 중 {Math.min(page, rows.length - limit)}행 더 보기
					</button>
				</div>
			)}
		</div>
	);
}
