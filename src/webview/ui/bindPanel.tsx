import { useState } from 'react';
import { datasetId } from '../../core/datasetId';
import { planAttributes } from '../../core/designEdit';
import type { MetaObject } from '../../core/metainfoTypes';
import type { DatasetSummary } from '../../core/protocol';
import type { TextEditPlan } from '../../core/xfdl';
import { indices, valueProperty, type Component } from '../design/components';
import { columnsOf as columnNodes, innerDataset, newBind, remove, rowsOf } from '../design/datasetTools';
import { useDesign } from '../design/designContext';
import { datasetFields } from '../design/propertyModel';
import { EmptyState } from './emptyState';
import { KvTable, type KvGroup, type KvRow, type KvView } from './kvTable';
import { ListCell } from './listCell';
import { ToolButton } from './toolButton';

function bindableProperties(type: string) {
	// A Grid shows its rows through binddataset, and its cells bind the columns.
	if (type === 'Grid') {
		return [];
	}
	const shared = ['enable', 'visible', 'cssclass', 'tooltiptext'];
	const main = valueProperty(type);
	if (main === 'value') {
		return ['value', ...type === 'CheckBox' ? ['text'] : [], 'readonly', ...shared];
	}
	return main ? [main, ...shared] : shared;
}

type BindValues = Record<'propid' | 'datasetid' | 'columnid', string>;

export function BindPanel({ xml, form, item, object, datasets, cells, view, setView, apply }: {
	xml: string;
	form: Element;
	item: Component;
	object?: MetaObject;
	datasets: readonly DatasetSummary[];
	/** Bindings inside a Grid: of its selected cells, or a list of all of them. */
	cells?: KvGroup;
	view: KvView;
	setView: (view: KvView) => void;
	apply: (edits: TextEditPlan[]) => boolean;
}) {
	const { editList, hasList, removeDataset } = useDesign();
	const { element, path: compid } = item;
	const type = element.tagName;
	const main = valueProperty(type);
	const [draft, setDraft] = useState<BindValues>();
	const binds = [...form.querySelectorAll(':scope > Bind > BindItem')].filter(node => node.getAttribute('compid') === compid);
	const used = binds.map(node => node.getAttribute('propid') ?? '');
	const free = bindableProperties(type).filter(name => !used.includes(name));
	const ids = datasets.map(dataset => dataset.id);
	const columnsOf = (id: string) => datasets.find(dataset => dataset.id === id)?.columns ?? [];
	const change = (node: Element, values: Record<string, string | undefined>) =>
		void apply(planAttributes(xml, indices(node), node.tagName, values));

	const inner = innerDataset(element);
	const fields = datasetFields(type, object);
	const [listDataset] = fields;

	const listColumns = inner ? columnNodes(inner).map(column => column.id) : columnsOf(datasetId(element.getAttribute(listDataset)));

	const listRows = fields.map((name): KvRow => {
		const value = element.getAttribute(name) ?? '';
		if (inner && name === listDataset) {
			const text = '직접 입력한 목록 ' + rowsOf(inner).length + '행';
			return {
				name, text, set: true,
				cell: (
					<div className="value-cell">
						<button type="button" className="value list-open" aria-label={name + ' 편집'} title="목록 편집 창을 엽니다." onClick={() => editList(item)}>{text}</button>
						<button type="button" className="icon script-btn codicon codicon-trash" title="목록을 삭제하고 Dataset을 고를 수 있게 합니다."
							aria-label={name + ' 삭제'} onClick={() => removeDataset(inner)} />
					</div>
				),
			};
		}
		return {
			name, text: value, set: !!value, description: object?.properties.find(property => property.name === name)?.description,
			cell: <ListCell label={name} value={value} optional options={name === listDataset ? ids : listColumns}
				commit={next => change(element, { [name]: next || undefined })} />,
		};
	});

	function bindRow(name: string, values: BindValues, commit: (next: Partial<BindValues>) => void, drop: () => void): KvRow {
		const { propid, datasetid, columnid } = values;
		return {
			name, text: datasetid + '.' + columnid, set: !!propid && !!datasetid && !!columnid,
			label: <ListCell label={name + ' 속성'} value={propid} options={free} commit={next => commit({ propid: next })} />,
			cell: (
				<div className="value-cell">
					<ListCell label={name + ' Dataset'} value={datasetid} options={ids} commit={next => commit({
						datasetid: next, columnid: columnsOf(next).includes(columnid) ? columnid : '',
					})} />
					<span className="kv-dot">.</span>
					<ListCell label={name + ' 컬럼'} value={columnid} options={columnsOf(datasetid)} commit={next => commit({ columnid: next })} />
					<button type="button" className="icon script-btn codicon codicon-trash" title="바인딩을 삭제합니다." aria-label={name + ' 삭제'} onClick={drop} />
				</div>
			),
		};
	}

	const bindRows = binds.map((node, index) => {
		// IDs written by hand can repeat, and the table needs one name per row.
		const name = binds.findIndex(other => other.id === node.id) === index ? node.id : node.id + ' (' + (index + 1) + ')';
		const get = (name: string) => node.getAttribute(name) ?? '';
		return bindRow(name, { propid: get('propid'), datasetid: get('datasetid'), columnid: get('columnid') },
			next => change(node, next), () => apply(remove(xml, node)));
	});
	if (draft) {
		// The binding is written once every part is chosen.
		bindRows.push(bindRow('새 바인딩', draft, next => {
			const values = { ...draft, ...next };
			const complete = values.propid && values.datasetid && values.columnid;
			setDraft(complete && apply(newBind(xml, form, { compid, ...values })) ? undefined : values);
		}, () => setDraft(undefined)));
	}

	const groups = [{ name: 'Dataset', rows: listRows }, ...cells ? [cells] : [], { name: 'Bind', rows: bindRows }].filter(group => group.rows.length);
	return (
		<div className="bind-pane">
			{groups.length > 0 && <KvTable groups={groups} view={view} setView={setView} headers={groups.length > 1} />}
			{!inner && hasList(item) && !element.getAttribute(listDataset) && (
				<ToolButton icon="list-unordered" label="목록 직접 입력" className="bind-add" onClick={() => editList(item)} />
			)}
			{!ids.length ? (
				<EmptyState icon="database" hint="Objects에서 Dataset을 먼저 추가해 주세요">바인딩할 Dataset 없음</EmptyState>
			) : (
				<>
					{!bindRows.length && free.length > 0 && (
						<EmptyState icon="link" hint={main && '바인딩을 추가하거나 Objects의 컬럼을 캔버스로 끌어 놓아 주세요'}>{main} 바인딩 없음</EmptyState>
					)}
					{!draft && free.length > 0 && (
						<ToolButton icon="add" label="바인딩 추가" className="bind-add" onClick={() => setDraft({
							propid: free[0], datasetid: ids.length === 1 ? ids[0] : '', columnid: '',
						})} />
					)}
				</>
			)}
		</div>
	);
}
