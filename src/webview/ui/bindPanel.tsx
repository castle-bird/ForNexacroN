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
	const [draft, setDraft] = useState<{ propid?: string; datasetid: string }>({ datasetid: '' });
	const propid = draft.propid && free.includes(draft.propid) ? draft.propid : free[0] ?? '';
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
				const options = name === list.dataset ? ids : columns(element.getAttribute(list.dataset) ?? '');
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
				return (
					<fieldset key={index} data-bind={node.id}>
						<legend>{node.id} <button type="button" className="fnx-mini-btn" aria-label={node.id + ' 삭제'}
							onClick={() => apply(remove(xml, node))}>삭제</button></legend>
						<Choice label={node.id + ' 속성'} value={get('propid')} options={free} empty="속성"
							commit={value => change(node, { propid: value })} />
						<Choice label={node.id + ' Dataset'} value={get('datasetid')} options={ids} empty="Dataset"
							commit={value => change(node, {
								datasetid: value, columnid: columns(value).includes(get('columnid')) ? get('columnid') : '',
							})} />
						<Choice label={node.id + ' 컬럼'} value={get('columnid')} options={columns(get('datasetid'))} empty="컬럼"
							commit={value => change(node, { columnid: value })} />
					</fieldset>
				);
			})}
			{free.length > 0 && ids.length > 0 && (
				<fieldset data-bind="">
					<legend>새 바인딩</legend>
					<Choice label="새 바인딩 속성" value={propid} options={free} empty="속성"
						commit={value => setDraft({ ...draft, propid: value })} />
					<Choice label="새 바인딩 Dataset" value={draft.datasetid} options={ids} empty="Dataset"
						commit={value => setDraft({ propid, datasetid: value })} />
					<Choice label="새 바인딩 컬럼" value="" options={columns(draft.datasetid)} empty="컬럼을 선택하면 연결"
						commit={columnid => {
							if (apply(newBind(xml, form, { compid, propid, datasetid: draft.datasetid, columnid }))) {
								setDraft({ datasetid: '' });
							}
						}} />
				</fieldset>
			)}
			{!ids.length && <p className="fnx-api-empty">Objects에서 Dataset을 먼저 추가해 주세요.</p>}
		</div>
	);
}
