import { useState } from 'react';
import { planAttributes } from '../../core/designEdit';
import type { DatasetSummary } from '../../core/protocol';
import type { TextEditPlan } from '../../core/xfdl';
import { bindPath, indices, type Component } from './componentTools';
import { newBind, remove } from './datasetTools';
import { Choice } from './fields';

const listFields: Record<string, { dataset: string; columns: string[] }> = {
	Grid: { dataset: 'binddataset', columns: [] },
	Combo: { dataset: 'innerdataset', columns: ['codecolumn', 'datacolumn'] },
	Radio: { dataset: 'innerdataset', columns: ['codecolumn', 'datacolumn'] },
};
const valueTypes = ['Edit', 'MaskEdit', 'TextArea', 'CheckBox', 'Radio', 'Combo'];

function bindableProperties(type: string) {
	const shared = ['enable', 'visible', 'cssclass', 'tooltiptext'];
	if (valueTypes.includes(type)) {
		return ['value', ...type === 'CheckBox' ? ['text'] : [], 'readonly', ...shared];
	}
	return ['Button', 'Static'].includes(type) ? ['text', ...shared] : shared;
}

type BindValues = Record<'propid' | 'datasetid' | 'columnid', string>;

function BindFields({ name, values, properties, datasets, commit }: {
	name: string;
	values: BindValues;
	properties: string[];
	datasets: readonly DatasetSummary[];
	commit: (values: Partial<BindValues>) => void;
}) {
	const columns = (id: string) => datasets.find(dataset => dataset.id === id)?.columns ?? [];
	return (
		<>
			<label>
				<span>컴포넌트 속성</span>
				<Choice label={name + ' 속성'} value={values.propid} options={properties} empty="선택"
					commit={propid => commit({ propid })} />
			</label>
			<label>
				<span>Dataset</span>
				<Choice label={name + ' Dataset'} value={values.datasetid} options={datasets.map(dataset => dataset.id)} empty="선택"
					commit={datasetid => commit({
						datasetid, columnid: columns(datasetid).includes(values.columnid) ? values.columnid : '',
					})} />
			</label>
			<label>
				<span>컬럼</span>
				<Choice label={name + ' 컬럼'} value={values.columnid} options={columns(values.datasetid)} empty="선택"
					commit={columnid => commit({ columnid })} />
			</label>
		</>
	);
}

export function BindPanel({ xml, form, item, datasets, apply }: {
	xml: string;
	form: Element;
	item: Component;
	datasets: readonly DatasetSummary[];
	apply: (edits: TextEditPlan[]) => boolean;
}) {
	const { element } = item;
	const type = element.tagName;
	const compid = bindPath(item);
	const binds = [...form.querySelectorAll(':scope > Bind > BindItem')].filter(node => node.getAttribute('compid') === compid);
	const used = binds.map(node => node.getAttribute('propid') ?? '');
	const free = bindableProperties(type).filter(name => !used.includes(name));
	const [draft, setDraft] = useState<BindValues>();
	const list = listFields[type];
	const inner = list && element.querySelector(':scope > Dataset');

	const ids = datasets.map(dataset => dataset.id);
	const columns = (id: string) => datasets.find(dataset => dataset.id === id)?.columns ?? [];
	const change = (node: Element, values: Record<string, string>) =>
		void apply(planAttributes(xml, indices(node), node.tagName, values));

	return (
		<div className="fnx-properties fnx-binds">
			<div className="fnx-property-type">{type} · {element.id}</div>
			{inner && <p className="fnx-api-empty">컴포넌트 내부 Dataset을 사용 중입니다. 목록은 Source에서 수정해 주세요.</p>}
			{list && !inner && [list.dataset, ...list.columns].map(name => {
				const current = element.getAttribute(name) ?? '';
				const options = name === list.dataset ? ids : datasets.find(dataset => dataset.id === element.getAttribute(list.dataset))?.columns ?? [];
				return (
					<label key={name}>
						<span>{name}</span>
						<Choice label={name} value={current} options={options} empty="(없음)"
							commit={value => change(element, { [name]: value })} />
					</label>
				);
			})}
			{binds.map((node, index) => {
				const get = (name: string) => node.getAttribute(name) ?? '';
				const values = { propid: get('propid'), datasetid: get('datasetid'), columnid: get('columnid') };
				return (
					<fieldset key={index} data-bind={node.id}>
						<legend title={node.id}>{values.propid || '속성 없음'} ← {values.datasetid || 'Dataset 없음'}.{values.columnid || '컬럼 없음'}</legend>
						<BindFields name={node.id} values={values} properties={free} datasets={datasets} commit={next => change(node, next)} />
						<button type="button" className="fnx-mini-btn" aria-label={node.id + ' 삭제'}
							onClick={() => apply(remove(xml, node))}>연결 해제</button>
					</fieldset>
				);
			})}
			{!binds.length && !draft && ids.length > 0 && (
				<p className="fnx-api-empty">Dataset 컬럼의 값을 {element.id}의 속성에 표시하려면 바인딩을 추가해 주세요.</p>
			)}
			{draft && (
				<fieldset data-bind="">
					<legend>새 바인딩</legend>
					<BindFields name="새 바인딩" values={draft} properties={free} datasets={datasets}
						commit={next => setDraft({ ...draft, ...next })} />
					<div className="fnx-bind-actions">
						<button type="button" className="fnx-mini-btn" disabled={!draft.propid || !draft.columnid} onClick={() => {
							if (apply(newBind(xml, form, { compid, ...draft }))) {
								setDraft(undefined);
							}
						}}>연결</button>
						<button type="button" className="fnx-mini-btn" onClick={() => setDraft(undefined)}>취소</button>
					</div>
				</fieldset>
			)}
			{!draft && free.length > 0 && ids.length > 0 && (
				<button type="button" className="fnx-tool-btn fnx-bind-add" onClick={() => setDraft({
					propid: free[0], datasetid: ids.length === 1 ? ids[0] : '', columnid: '',
				})}>+ 바인딩 추가</button>
			)}
			{!ids.length && <p className="fnx-api-empty">Objects에서 Dataset을 먼저 추가해 주세요.</p>}
		</div>
	);
}
