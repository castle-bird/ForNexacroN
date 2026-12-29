import { useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { inspectable } from '../design/components';
import { useDesign, type Design } from '../design/designContext';
import type { FormModel } from '../design/formModel';
import type { Target } from '../design/propertyModel';
import { useEditorStore, type InspectorTab } from '../store';
import { BindPanel } from './bindPanel';
import { EmptyState } from './emptyState';
import { EventPanel } from './eventPanel';
import { defaultKvView } from './kvTable';
import { PropertyPanel } from './propertyPanel';
import { StylePanel } from './stylePanel';
import { Tabs, type Maximize } from './tabs';

/** What the panel edits: the selected components, or the Form while nothing is selected. */
function inspected({ selection, objectFor, changeAll, changeForm }: Design, { element, id, width, height }: FormModel) {
	if (selection.length) {
		return {
			target: selection.map(item => item.key).join(),
			targets: selection.map((item): Target => ({ tag: item.element.tagName, attrs: item.attrs, object: objectFor(item.element) })),
			change: changeAll,
			// Events of a single component.
			owner: selection.length === 1 ? selection[0] : undefined,
		};
	}
	const attrs = Object.fromEntries([...element.attributes].map(attr => [attr.name, attr.value]));
	return {
		target: id,
		targets: [{ tag: 'Form', attrs: { ...attrs, width: String(width), height: String(height) }, object: objectFor(element) }],
		change: changeForm,
		owner: { element, path: id },
	};
}

/** Upper half of the right panel: everything about the selected component. */
export function InspectorPane({ collapsed, maximize }: { collapsed: boolean; maximize: Maximize }) {
	const design = useDesign();
	const active = useEditorStore(state => state.inspectorTab);
	const enums = useEditorStore(state => state.meta?.enums);
	const files = useEditorStore(state => state.styles);
	const [view, setView] = useState(defaultKvView);
	const { xml, form, selection, datasets } = design;

	function body(form: FormModel) {
		if (!selection.every(item => inspectable(item.element.tagName))) {
			return <EmptyState icon="inspect" hint="Source에서 수정해 주세요">여기서 편집할 수 없는 컴포넌트</EmptyState>;
		}
		const { target, targets, change, owner } = inspected(design, form);
		const [{ tag, object }] = targets;
		const item = selection.length === 1 ? selection[0] : undefined;
		const panels: Record<InspectorTab, () => ReactNode> = {
			Property: () => (
				<PropertyPanel target={target} targets={targets} item={item} enums={enums} files={files} view={view} setView={setView}
					change={change} rename={design.rename} />
			),
			Event: () => owner ? (
				<EventPanel target={target} element={owner.element} object={object} view={view} setView={setView}
					change={change} open={name => design.openEvent(owner, name)} />
			) : <EmptyState icon="symbol-event" hint="이벤트는 컴포넌트마다 따로 연결합니다">컴포넌트를 하나만 골라 주세요</EmptyState>,
			Bind: () => item ? (
				<BindPanel key={target} xml={xml} form={form.element} item={item} object={object} datasets={datasets}
					view={view} setView={setView} apply={design.apply} />
			) : <EmptyState icon="link" hint="바인딩은 컴포넌트마다 따로 연결합니다">컴포넌트를 하나만 골라 주세요</EmptyState>,
			Style: () => <StylePanel target={target} targets={targets} enums={enums} files={files} change={change} />,
		};
		return (
			<>
				<div className="inspector-target">
					<span>{selection.length > 1 ? selection.length + '개 선택' : tag + ' · ' + (item?.element.id ?? form.id)}</span>
					{item && tag === 'Tab' && (
						<button type="button" className="btn-tool" title="Tabpage를 추가합니다." onClick={() => design.addPage(item)}>
							<span className="codicon codicon-add" aria-hidden="true" />Tabpage
						</button>
					)}
				</div>
				{panels[active]()}
			</>
		);
	}

	const content = form ? body(form) : <EmptyState kind="warning">Source에서 Form의 XML과 크기를 확인해 주세요.</EmptyState>;
	return (
		<div className={clsx('pane', { collapsed })} data-testid="inspector">
			<Tabs active={active} onActive={tab => useEditorStore.setState({ inspectorTab: tab as InspectorTab })} maximize={maximize}
				items={{ Property: content, Event: content, Bind: content, Style: content }} />
		</div>
	);
}
