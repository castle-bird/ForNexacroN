// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/dataEditor.tsx).
import { useRef, useState, type KeyboardEvent } from 'react';
import { clsx } from 'clsx';
import { moveElement, planAttributes } from '../../core/designEdit';
import { indices } from '../design/components';
import { columnsOf, idProblem } from '../design/datasetTools';
import { useDesign } from '../design/designContext';
import { useEditorStore } from '../store';
import { CellInput } from './datasetCell';
import { useRowDrag } from './rowDrag';
import { ToolButton } from './toolButton';

const fallbackTypes = ['STRING', 'INT', 'FLOAT', 'BIGDECIMAL', 'DATE', 'TIME', 'DATETIME', 'BLOB'];

const sizeProblem = (size: string) => /^\d*$/.test(size) ? undefined : '숫자로 입력해 주세요.';

/** Upper half of the Dataset window. */
export function DatasetColumns({ dataset }: { dataset: Element }) {
	const { xml, apply, addColumn, renameDataset, removeDataset } = useDesign();
	const columnTypes = useEditorStore(state => state.meta?.enums.DatasetColumnType);
	const types = columnTypes?.length ? columnTypes.map(option => option.name) : fallbackTypes;
	const [selected, setSelected] = useState(-1);
	const body = useRef<HTMLTableSectionElement>(null);
	const columns = columnsOf(dataset);
	const active = selected < 0 ? undefined : columns.at(selected);

	function moveColumn(from: number, to: number) {
		if (columns[to] && from !== to && apply(moveElement(xml, indices(columns[from]), indices(columns[to]), to < from ? 'before' : 'after'))) {
			setSelected(to);
		}
	}

	const order = columns.map((_, uid) => ({ uid }));
	const dropped = useRef(order);
	const { handleProps, rowProps, dropClass } = useRowDrag<{ uid: number }>(
		update => {
			dropped.current = typeof update === 'function' ? update(order) : update;
		},
		uid => moveColumn(uid, dropped.current.findIndex(row => row.uid === uid)),
	);

	function focus(row: number, cell: number) {
		const field = body.current?.rows[row]?.cells[cell]?.querySelector<HTMLElement>('input, select');
		field?.focus();
		return Boolean(field);
	}

	function row(column: Element, index: number) {
		const get = (name: string) => column.getAttribute(name) ?? '';
		const change = (name: string) => (value: string) => apply(planAttributes(xml, indices(column), column.tagName, { [name]: value }));
		// Tab keeps the order of the browser, which includes the type list.
		const move = (cell: number) => (rows: number, cells: number) => !cells && focus(index + rows, cell);
		const type = get('type');
		return (
			<tr key={index} className={clsx({ selected: selected === index }, dropClass(index))} {...rowProps(index)}
				onClick={() => setSelected(index)} onFocus={() => setSelected(index)}>
				<td>
					<button type="button" className="data-row-handle" title="끌어서 컬럼 순서 변경" aria-label={`${index + 1}번 컬럼 이동`} {...handleProps(index)}>
						<span className="codicon codicon-gripper" aria-hidden="true" /> {index + 1}
					</button>
				</td>
				<td>
					<CellInput label={column.id + ' ID'} value={column.id} move={move(1)} commit={id => renameDataset(dataset, column, id)}
						validate={id => idProblem(id, columns.map(other => other.id))} />
				</td>
				<td>
					<select aria-label={column.id + ' type'} value={type} onChange={event => change('type')(event.target.value)}
						onKeyDown={(event: KeyboardEvent) => {
							const rows = { ArrowUp: -1, ArrowDown: 1 }[event.key];
							if (rows && !event.altKey) {
								event.preventDefault();
								focus(index + rows, 2);
							}
						}}>
						<option value="">기본</option>
						{[...new Set(type ? [...types, type] : types)].map(option => <option key={option}>{option}</option>)}
					</select>
				</td>
				<td>
					<CellInput label={column.id + ' size'} value={get('size')} inputMode="numeric" validate={sizeProblem} move={move(3)} commit={change('size')} />
				</td>
				<td>
					{column.tagName === 'ConstColumn' && (
						<CellInput label={column.id + ' 고정값'} value={get('value')} move={move(4)} commit={change('value')} />
					)}
				</td>
			</tr>
		);
	}

	return (
		<div className="data-editor-body dataset-columns">
			<div className="data-editor-tools">
				<span className="dataset-section-title">컬럼 {columns.length}</span>
				<ToolButton icon="add" label="컬럼 추가" className="accent" onClick={() => addColumn(dataset) && setSelected(columns.length)} />
				<ToolButton icon="trash" label="삭제" disabled={!active} aria-label="컬럼 삭제"
					onClick={() => active && removeDataset(dataset, active) && setSelected(Math.min(selected, columns.length - 2))} />
				<span className="tools-gap" />
				<button type="button" className="icon codicon codicon-arrow-up" title="위로 이동" aria-label="컬럼 위로 이동"
					disabled={!active || selected === 0} onClick={() => moveColumn(selected, selected - 1)} />
				<button type="button" className="icon codicon codicon-arrow-down" title="아래로 이동" aria-label="컬럼 아래로 이동"
					disabled={!active || selected === columns.length - 1} onClick={() => moveColumn(selected, selected + 1)} />
			</div>
			<div className="data-editor-table-wrap">
				{columns.length ? (
					<table>
						<colgroup>
							<col style={{ width: 52 }} />
							<col style={{ width: '34%' }} />
							<col style={{ width: 132 }} />
							<col style={{ width: 90 }} />
							<col />
						</colgroup>
						<thead><tr><th>No</th><th>ID</th><th>type</th><th>size</th><th>고정값</th></tr></thead>
						<tbody ref={body}>{columns.map(row)}</tbody>
					</table>
				) : <p className="table-empty">컬럼이 없습니다. 위의 컬럼 추가 버튼으로 추가해 주세요.</p>}
			</div>
		</div>
	);
}
