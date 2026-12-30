import { useState, type ReactNode } from 'react';
import { decodeSsv, encodeSsv, SSV_ETX, SSV_RS, SSV_US } from '../../core/ssv';
import { decodePlatformXml, encodePlatformXml } from '../../core/platformXml';
import { decodeNexacroJson, encodeNexacroJson } from '../../core/nexacroJson';
import { detectNexacroFormat, type NexacroDataset, type NexacroFormat, type NexacroPayload, type NexacroRow } from '../../core/nexacroData';
import type { BodyMode } from '../../core/apiTest';
import { EmptyState } from './emptyState';
import { notify } from '../store';

const codecs = {
	ssv: { decode: decodeSsv, encode: encodeSsv },
	'platform-xml': { decode: decodePlatformXml, encode: encodePlatformXml },
	'nexacro-json': { decode: decodeNexacroJson, encode: (payload: NexacroPayload) => encodeNexacroJson(payload, { pretty: true }) },
};

export const isDatasetMode = (mode: BodyMode): mode is NexacroFormat => Object.hasOwn(codecs, mode);
export const encodeDatasetBody = (payload: NexacroPayload) => codecs[payload.format].encode(payload);

export function assertXmlBody(body: string) {
	if (new DOMParser().parseFromString(body, 'application/xml').querySelector('parsererror')) {
		throw new Error('XML 문법이 올바르지 않습니다.');
	}
}

export function decodeDatasetBody(format: NexacroFormat, body: string, editing = false): NexacroPayload {
	if (editing && !body.trim()) { return { format, parameters: [], datasets: [] }; }
	if (format === 'platform-xml') { assertXmlBody(body); }
	if (format === 'nexacro-json' && detectNexacroFormat(body) !== format) {
		throw new Error('Nexacro JSON의 Parameters 또는 Datasets 구조를 확인해 주세요.');
	}
	const payload = codecs[format].decode(body);
	if (editing && payload.warnings?.length) { throw new Error(payload.warnings[0]); }
	return payload;
}

const put = <T,>(list: T[], at: number, item: T) => list.map((old, index) => index === at ? item : old);
const drop = <T,>(list: T[], at: number) => list.filter((_, index) => index !== at);
const rowTypes: NexacroRow['type'][] = ['N', 'I', 'U', 'D'];
const PAGE_SIZE = 50;

function nextId(prefix: string, items: { id: string }[]) {
	let index = 1;
	while (items.some(({ id }) => id === prefix + index)) { index++; }
	return prefix + index;
}

function idError(value: string, others: { id: string }[], format: NexacroFormat, isColumn = false) {
	if (!value || others.some(item => item.id === value)) { return '비어 있거나 중복된 이름입니다.'; }
	if ((format === 'ssv' && /[:=\r\n\x1e\x1f\x03]/.test(value))
		|| (isColumn && value === '_RowType_')) { return '이름에 사용할 수 없는 문자가 포함되어 있습니다.'; }
	return undefined;
}

function Field({ value, label, commit, validate, placeholder }: {
	value: string; label: string; commit(value: string): void; validate?(value: string): string | undefined; placeholder?: string;
}) {
	const [draft, setDraft] = useState<string>();
	return <input aria-label={label} placeholder={placeholder} value={draft ?? value} onChange={event => setDraft(event.target.value)}
		onBlur={event => {
			const next = event.currentTarget.value.trim();
			setDraft(undefined);
			if (draft === undefined || next === value) { return; }
			const issue = validate?.(next);
			if (issue) { notify(issue, true); } else { commit(next); }
		}}
		onKeyDown={event => {
			if (event.nativeEvent.isComposing) { return; }
			if (event.key === 'Escape') { event.stopPropagation(); setDraft(undefined); }
			if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
		}} />;
}

function GridValue({ value, label, onChange, original, changed, ssvValue }: {
	value: string | undefined; label: string; onChange?(value: string | undefined): void;
	original?: string; changed?: boolean; ssvValue?: boolean;
}) {
	return <div className={`api-cell${changed ? ' changed' : ''}`}>
		{onChange ? <>
			<textarea rows={1} spellCheck={false} aria-label={label} placeholder={value === undefined ? 'NULL' : undefined}
				value={value ?? ''} onChange={event => {
					const next = event.target.value;
					if (ssvValue && (next.includes(SSV_RS) || next.includes(SSV_US) || next === SSV_ETX)) {
						notify('SSV 값에 구분 문자를 입력할 수 없습니다.', true);
					} else { onChange(next); }
				}} />
			<button type="button" className="api-null" aria-pressed={value === undefined}
				aria-label={label + (value === undefined ? ' 빈 문자열로 바꾸기' : ' NULL로 바꾸기')}
				onClick={() => onChange(value === undefined ? '' : undefined)}>NULL</button>
		</> : value === undefined ? <span className="api-muted">NULL</span> : <span>{value}</span>}
		{changed && <small className="api-org" title={original ?? 'NULL'}>OrgRow · {original === undefined ? 'NULL' : original || '빈 문자열'}</small>}
	</div>;
}

function Parameters({ payload, onChange }: { payload: NexacroPayload; onChange?: (payload: NexacroPayload) => void }) {
	const { parameters, format } = payload;
	return <section className="api-dataset-section">
		<div className="api-section-head"><h3>Parameters</h3>
			{onChange && <button type="button" className="api-test-add" onClick={() => onChange({
				...payload, parameters: [...parameters, { id: nextId('param', parameters), type: 'STRING', value: '' }],
			})}><span className="codicon codicon-add" aria-hidden="true" />Parameter</button>}
		</div>
		{parameters.length ? <div className="api-table-scroll"><table className="api-test-table api-parameter-table">
			<thead><tr><th scope="col">ID</th><th scope="col">Type</th><th scope="col">Value</th>{onChange && <th />}</tr></thead>
			<tbody>{parameters.map((param, index) => {
				const replace = (patch: Partial<typeof param>) => onChange?.({ ...payload, parameters: put(parameters, index, { ...param, ...patch }) });
				const logical = !onChange && /^(errorcode|errormsg)$/i.test(param.id);
				return <tr key={index} className={logical ? 'api-error-param' : undefined}>
					<td>{onChange ? <Field label="Parameter ID" value={param.id} commit={id => replace({ id })}
						validate={id => idError(id, drop(parameters, index), format)} /> : param.id}</td>
					<td>{onChange ? <Field label="Parameter Type" value={param.type ?? ''} placeholder="STRING"
						validate={type => idError(type || 'STRING', [], format)} commit={type => replace({ type: type || undefined })} /> : param.type ?? 'STRING'}</td>
					<td><GridValue value={param.value} ssvValue={format === 'ssv'} label={param.id + ' 값'}
						onChange={onChange && (value => replace({ value }))} /></td>
					{onChange && <td><Remove label={param.id + ' 삭제'} onClick={() => onChange({ ...payload, parameters: drop(parameters, index) })} /></td>}
				</tr>;
			})}</tbody>
		</table></div> : <span className="api-muted">파라미터가 없습니다.</span>}
	</section>;
}

function Remove({ label, onClick }: { label: string; onClick(): void }) {
	return <button type="button" className="api-icon codicon codicon-trash" aria-label={label} title={label} onClick={onClick} />;
}

function ownValue(values: NexacroRow['values'], id: string) {
	return Object.hasOwn(values, id) ? values[id] : undefined;
}

function remap(values: NexacroRow['values'], oldId: string, id?: string) {
	const next = { ...values };
	delete next[oldId];
	return id === undefined ? next : { ...next, [id]: ownValue(values, oldId) };
}

function DatasetGrid({ dataset, format, onChange, tools }: {
	dataset: NexacroDataset; format: NexacroFormat; onChange?: (dataset: NexacroDataset) => void; tools?: ReactNode;
}) {
	const { columns, constColumns, rows } = dataset;
	const [page, setPage] = useState(0);
	const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
	const currentPage = Math.min(page, pages - 1);
	const start = currentPage * PAGE_SIZE;
	function changeColumn(index: number, patch?: Partial<NexacroDataset['columns'][number]>) {
		const old = columns[index];
		const rename = !patch || (patch.id !== undefined && patch.id !== old.id);
		onChange?.({
			...dataset, columns: patch ? put(columns, index, { ...old, ...patch }) : drop(columns, index),
			rows: rename ? rows.map(row => ({
				...row, values: remap(row.values, old.id, patch?.id),
				orgValues: row.orgValues && remap(row.orgValues, old.id, patch?.id),
			})) : rows,
		});
	}
	function addRow() {
		if (!onChange) { return; }
		onChange({ ...dataset, rows: [...rows, { type: 'I', values: {} }] });
		setPage(Math.floor(rows.length / PAGE_SIZE));
	}
	return <>
		{constColumns.length > 0 && <div className="api-const-strip">
			<strong>ConstColumn</strong>
			{constColumns.map((col, index) => <span className="api-const" key={index}>{col.id} <small>{col.type}</small> = {col.value ?? 'NULL'}</span>)}
		</div>}
		{onChange && <div className="api-test-row api-grid-tools">
			{tools}
			<button type="button" className="api-test-add" onClick={() => onChange({
				...dataset, columns: [...columns, { id: nextId('col', [...columns, ...constColumns]), type: 'STRING' }],
			})}><span className="codicon codicon-add" aria-hidden="true" />Column</button>
			<button type="button" className="api-test-add" onClick={addRow}><span className="codicon codicon-add" aria-hidden="true" />행 추가</button>
		</div>}
		<div className="api-table-scroll"><table className="api-test-table api-data-grid">
			<thead><tr><th scope="col">_RowType_</th>{columns.map((col, index) => <th scope="col" key={index}>
				{onChange ? <div className="api-column">
					<Field label={col.id + ' ID'} value={col.id} commit={id => changeColumn(index, { id })}
						validate={id => idError(id, [...drop(columns, index), ...constColumns], format, true)} />
					<Field label={col.id + ' Type'} value={col.type} placeholder="STRING" commit={type => changeColumn(index, { type: type || 'STRING' })}
						validate={type => idError(type || 'STRING', [], format)} />
					<Remove label={col.id + ' 열 삭제'} onClick={() => changeColumn(index)} />
				</div> : <>{col.id} <small className="api-muted">{col.type}</small></>}
			</th>)}{onChange && <th />}</tr></thead>
			<tbody>{rows.slice(start, start + PAGE_SIZE).map((row, offset) => {
				const index = start + offset;
				const replace = (patch: Partial<NexacroRow>) => onChange?.({ ...dataset, rows: put(rows, index, { ...row, ...patch }) });
				return <tr key={index}><td>
					{onChange ? <select aria-label={`${index + 1}행 유형`} value={row.type}
						onChange={event => replace({ type: event.target.value as NexacroRow['type'] })}>
						{rowTypes.map(type => <option key={type}>{type}</option>)}</select>
						: <span className={`api-rowtype row-${row.type}`}>{row.type}</span>}
					{row.type === 'U' && row.orgValues && <small className="api-org">OrgRow</small>}
				</td>{columns.map((col, colIndex) => {
					const value = ownValue(row.values, col.id);
					const original = row.orgValues && ownValue(row.orgValues, col.id);
					return <td key={colIndex}><GridValue value={value} label={`${index + 1}행 ${col.id}`}
						ssvValue={format === 'ssv'} original={original} changed={row.type === 'U' && !!row.orgValues && original !== value}
						onChange={onChange && (value => replace({ values: { ...row.values, [col.id]: value } }))} /></td>;
				})}{onChange && <td><Remove label={`${index + 1}행 삭제`}
					onClick={() => onChange({ ...dataset, rows: drop(rows, index) })} /></td>}</tr>;
			})}</tbody>
		</table></div>
		{!rows.length && <span className="api-muted">행이 없습니다.</span>}
		{pages > 1 && <div className="api-test-row api-page">
			<button type="button" className="api-icon codicon codicon-chevron-left" aria-label="이전 행 페이지"
				disabled={!currentPage} onClick={() => setPage(currentPage - 1)} />
			<span>{start + 1}–{Math.min(start + PAGE_SIZE, rows.length)} / {rows.length}</span>
			<button type="button" className="api-icon codicon codicon-chevron-right" aria-label="다음 행 페이지"
				disabled={currentPage + 1 === pages} onClick={() => setPage(currentPage + 1)} />
		</div>}
	</>;
}

export function ApiDatasetEditor({ payload, problem, onRaw, onChange, insert }: {
	payload?: NexacroPayload; problem?: string; onRaw?(): void; onChange?(payload: NexacroPayload): void;
	insert?: (onInserted: (id: string) => void) => ReactNode;
}) {
	const [selected, setSelected] = useState('');
	if (!payload) {
		return <div className="api-test-warn" role="alert">
			<span className="codicon codicon-warning" aria-hidden="true" />
			{problem ? 'Dataset을 열 수 없습니다. ' + problem : 'Dataset이 없습니다.'}
			{onRaw && <button type="button" className="api-test-link" onClick={onRaw}>Raw Body 열기</button>}
		</div>;
	}
	const { datasets, format } = payload;
	const index = Math.max(0, datasets.findIndex(ds => ds.id === selected));
	const dataset = datasets[index];
	return <div className="api-dataset">
		{!!payload.warnings?.length && <div className="api-test-warn" role="status">{payload.warnings.join(' · ')}</div>}
		<Parameters payload={payload} onChange={onChange} />
		<section className="api-dataset-section">
			<div className="api-section-head"><h3>Datasets</h3>
				{onChange && <button type="button" className="api-test-add" onClick={() => {
					const id = nextId('Dataset', datasets);
					onChange({ ...payload, datasets: [...datasets, { id, constColumns: [], columns: [{ id: 'col1', type: 'STRING' }], rows: [] }] });
					setSelected(id);
				}}><span className="codicon codicon-add" aria-hidden="true" />Dataset</button>}
				{insert?.(setSelected)}
			</div>
			{dataset ? <>
				<div className="api-test-tablist api-dataset-tabs" role="group" aria-label="Dataset 선택">
					{datasets.map((ds, at) => <button key={at} type="button" className={at === index ? 'active' : ''}
						aria-pressed={at === index} onClick={() => setSelected(ds.id)}>{ds.id} <span className="api-test-tab-count">{ds.rows.length}</span></button>)}
				</div>
				<DatasetGrid key={dataset.id} dataset={dataset} format={format}
					onChange={onChange && (next => onChange({ ...payload, datasets: put(datasets, index, next) }))}
					tools={onChange && <>
						<Field label="Dataset ID" value={dataset.id} validate={id => idError(id, drop(datasets, index), format)} commit={id => {
							onChange({ ...payload, datasets: put(datasets, index, { ...dataset, id }) });
							setSelected(id);
						}} />
						<Remove label={dataset.id + ' 삭제'} onClick={() => onChange({ ...payload, datasets: drop(datasets, index) })} />
					</>} />
			</> : <EmptyState compact>Dataset이 없습니다.</EmptyState>}
		</section>
	</div>;
}
