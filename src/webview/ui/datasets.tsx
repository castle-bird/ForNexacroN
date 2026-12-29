import { useEffect, useRef, useState } from 'react';
import { planAttributes } from '../../core/designEdit';
import type { DatasetSummary } from '../../core/protocol';
import type { TextEditPlan } from '../../core/xfdl';
import { indices } from '../design/components';
import { useDesign } from '../design/designContext';
import { notify, useEditorStore } from '../store';
import {
	cellOf, codeNotice, columnsOf, idProblem, memberIdProblem, newColumn, newRow, references, remove, renameData, setCell, storedCells,
} from '../design/datasetTools';
import { Choice, TextField } from './fields';

const columnTypes = ['STRING', 'INT', 'FLOAT', 'BIGDECIMAL', 'DATE', 'TIME', 'DATETIME', 'BLOB'];
const pageSize = 100;
export const columnMime = 'application/x-fnx-column';

function dragColumn(transfer: DataTransfer, dataset: string, column: string) {
	transfer.effectAllowed = 'link';
	transfer.setData(columnMime, JSON.stringify([dataset, column]));
	const ghost = document.createElement('div');
	ghost.className = 'fnx-drag-ghost';
	ghost.textContent = dataset + '.' + column;
	document.body.append(ghost);
	transfer.setDragImage(ghost, -8, -8);
	setTimeout(() => ghost.remove());
}

export function ObjectList({ form, globals, open, add }: {
	form: Element;
	globals: readonly DatasetSummary[];
	open: (index: number) => void;
	add: () => void;
}) {
	const datasets = [...form.querySelectorAll(':scope > Objects > Dataset')];
	const [expanded, setExpanded] = useState(new Set<string>());
	const others = [...form.querySelectorAll(':scope > Objects > *')].filter(node => node.tagName !== 'Dataset');
	// One click unfolds the columns; a double click opens the editor.
	function branch(id: string, detail: string, columns: string[][], edit?: () => void) {
		const key = (edit ? '' : '::') + id;
		const shown = expanded.has(key);
		// A form Dataset with the same ID hides the application one, so its columns cannot be bound.
		const draggable = !!edit || !datasets.some(node => node.id === id);
		return (
			<div key={key} className="fnx-dataset-node">
				<button type="button" data-dataset={id} aria-expanded={shown} title={edit && '더블클릭하면 편집 창이 열립니다'}
					onClick={() => {
						const next = new Set(expanded);
						if (!next.delete(key)) {
							next.add(key);
						}
						setExpanded(next);
					}}
					onDoubleClick={edit}>
					<span>{shown ? '▾' : '▸'} {id}</span>
					<small>{columns.length}열 · {detail}</small>
				</button>
				{shown && (
					<ul>
						{columns.map(([column, type], index) => (
							<li key={index} data-column={column} draggable={draggable}
								title={draggable ? '컴포넌트로 끌어 놓으면 바인딩됩니다' : '같은 ID의 폼 Dataset이 있어 바인딩할 수 없습니다'}
								onDragStart={event => dragColumn(event.dataTransfer, id, column)}>
								<span>{column}</span><small>{type}</small>
							</li>
						))}
						{!columns.length && <li className="fnx-api-empty">컬럼이 없습니다.</li>}
					</ul>
				)}
			</div>
		);
	}

	return (
		<div className="fnx-objects">
			<button type="button" className="fnx-tool-btn" onClick={add}>+ Dataset</button>
			{datasets.map((node, index) => branch(node.id, node.querySelectorAll(':scope > Rows > Row').length + '행',
				columnsOf(node).map(column => [column.id, column.getAttribute('type') ?? '']), () => open(index)))}
			{others.map((node, index) => (
				<div key={index}><span>{node.id}</span><small>{node.tagName} · 읽기 전용</small></div>
			))}
			{globals.map(item => branch(item.id, '전역 · 읽기 전용', item.columns.map(id => [id, ''])))}
			{!datasets.length && !others.length && !globals.length && <p className="fnx-api-empty">등록된 Dataset이 없습니다.</p>}
		</div>
	);
}

/** The Dataset that is open in the editor, if any. */
export function DatasetPopup() {
	const { xml, form, editing, setEditing, apply } = useDesign();
	const toast = useEditorStore(state => state.toast);
	const dataset = editing === undefined ? undefined : form?.element.querySelectorAll(':scope > Objects > Dataset')[editing];
	return form && dataset && (
		<DatasetEditor key={editing} xml={xml} form={form.element} dataset={dataset} message={toast?.message ?? ''}
			apply={apply} fail={message => notify(message, true)} notify={notify} close={() => setEditing(undefined)} />
	);
}

function DatasetEditor({ xml, form, dataset, message, apply, fail, notify, close }: {
	xml: string;
	form: Element;
	dataset: Element;
	message: string;
	apply: (edits: TextEditPlan[]) => boolean;
	fail: (message: string) => void;
	notify: (message: string) => void;
	close: () => void;
}) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [limit, setLimit] = useState(pageSize);
	useEffect(() => dialog.current?.showModal(), []);

	const columns = columnsOf(dataset);
	const fields = columns.filter(column => column.tagName === 'Column');
	const rows = [...dataset.querySelectorAll(':scope > Rows > Row')];

	function changeId(column: Element | undefined, id: string) {
		try {
			const { edits, notice } = renameData(xml, form, dataset, column, id);
			if (apply(edits)) {
				notify(notice);
			}
		} catch (error) {
			fail(error instanceof Error ? error.message : 'ID를 바꿀 수 없습니다.');
		}
	}

	function drop(column?: Element) {
		const target = column ?? dataset;
		const used = references(form, dataset.id, column?.id);
		if (used.length) {
			const names = new Set(used.map(({ element }) => element.getAttribute('compid') || element.closest('[binddataset]')?.id || element.id));
			fail([...names].join(', ') + '에서 ' + target.id + '을(를) 사용 중입니다. 바인딩을 먼저 해제해 주세요.');
			return;
		}
		const edits = remove(xml, target);
		for (const cell of column ? storedCells(dataset, column.id) : []) {
			edits.push(...remove(xml, cell));
		}
		if (apply(edits)) {
			notify(codeNotice(form, target.id));
			if (!column) {
				close();
			}
		}
	}

	return (
		<dialog ref={dialog} className="fnx-dataset" aria-label="Dataset 편집" onClose={close}>
			<header>
				<strong>Dataset</strong>
				<TextField label="Dataset ID" value={dataset.id} validate={id => memberIdProblem(form, id)}
					commit={id => changeId(undefined, id)} />
				<button type="button" className="fnx-tool-btn" onClick={() => drop()}>Dataset 삭제</button>
				<button type="button" className="fnx-tool-btn" onClick={close}>닫기</button>
			</header>
			{message && <div className="fnx-banner fnx-banner-warn">{message}</div>}
			<section>
				<h3>컬럼 {columns.length} <button type="button" className="fnx-tool-btn" onClick={() => apply(newColumn(xml, dataset))}>+ 컬럼</button></h3>
				<div className="fnx-dataset-table">
					<table>
						<thead><tr><th>ID</th><th>type</th><th>size</th><th>고정값</th><th /></tr></thead>
						<tbody>
							{columns.map((column, index) => {
								const change = (name: string) => (value: string) =>
									void apply(planAttributes(xml, indices(column), column.tagName, { [name]: value }));
								const get = (name: string) => column.getAttribute(name) ?? '';
								return (
									<tr key={index}>
										<td><TextField label={column.id + ' ID'} value={column.id}
											validate={id => idProblem(id, columns.map(other => other.id))}
											commit={id => changeId(column, id)} /></td>
										<td><Choice label={column.id + ' type'} value={get('type')} options={columnTypes} empty="기본"
											commit={change('type')} /></td>
										<td><TextField label={column.id + ' size'} value={get('size')} commit={change('size')}
											validate={size => /^\d+$/.test(size) ? undefined : '숫자로 입력해 주세요.'} /></td>
										<td>{column.tagName === 'ConstColumn' &&
											<TextField label={column.id + ' 고정값'} value={get('value')} commit={change('value')} />}</td>
										<td><button type="button" className="fnx-mini-btn" aria-label={column.id + ' 컬럼 삭제'}
											onClick={() => drop(column)}>삭제</button></td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
			</section>
			<section>
				<h3>행 {rows.length} <button type="button" className="fnx-tool-btn" disabled={!fields.length} onClick={() => {
					if (apply(newRow(xml, dataset))) {
						setLimit(Math.max(limit, rows.length + 1));
					}
				}}>+ 행</button></h3>
				<div className="fnx-dataset-table">
					<table>
						<thead><tr><th>#</th>{fields.map((column, index) => <th key={index}>{column.id}</th>)}<th /></tr></thead>
						<tbody>
							{rows.slice(0, limit).map((row, index) => (
								<tr key={index}>
									<th>{index}</th>
									{fields.map((column, position) => (
										<td key={position}><TextField label={index + '행 ' + column.id} value={cellOf(row, column.id)?.textContent ?? ''}
											commit={value => void apply(setCell(xml, row, column.id, value))} /></td>
									))}
									<td><button type="button" className="fnx-mini-btn" aria-label={index + '행 삭제'}
										onClick={() => apply(remove(xml, row))}>삭제</button></td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
				{rows.length > limit && (
					<button type="button" className="fnx-tool-btn" onClick={() => setLimit(limit + pageSize)}>
						나머지 {rows.length - limit}행 중 {Math.min(pageSize, rows.length - limit)}행 더 보기
					</button>
				)}
			</section>
		</dialog>
	);
}
