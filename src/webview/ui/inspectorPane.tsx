import { useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { inspectable, type Component } from '../design/components';
import { useDesign, type Design } from '../design/designContext';
import { attributesOf, type FormModel } from '../design/formModel';
import { layoutTarget, type Values } from '../design/layoutCommands';
import { layoutProperties, type Target } from '../design/propertyModel';
import { useEditorStore, type InspectorTab } from '../store';
import { BindPanel } from './bindPanel';
import { EmptyState } from './emptyState';
import { EventPanel } from './eventPanel';
import { boundCellsGroup, cellBindGroup, cellName } from './gridCellBind';
import { defaultKvView } from './kvTable';
import { PropertyPanel } from './propertyPanel';
import { datasetsFor } from '../design/datasetTools';
import { StylePanel } from './stylePanel';
import { Tabs, type Maximize } from './tabs';

/** What the panel edits: the selected components, or the Form while nothing is selected. */
function inspected({ form, selection, datasets, objectFor, objectForTag, changeAll, changeForm, updateLayout }: Design, { element, id, width, height }: FormModel) {
	const node = layoutTarget({ form, selection });
	const layout = node && { attrs: attributesOf(node), object: objectForTag('Layout') };
	/** The properties of the Layout are listed with its owner, but they belong to another tag. */
	const change = (values: Values) => layout && Object.keys(values).every(name => layoutProperties.includes(name)) ? updateLayout(values)
		: selection.length ? changeAll(values) : changeForm(values);
	if (selection.length) {
		return {
			target: selection.map(item => item.key).join(),
			targets: selection.map((item): Target => ({ tag: item.element.tagName, attrs: item.attrs, object: objectFor(item.element), datasets: datasetsFor(item.element, datasets), layout })),
			change,
			// Events of a single component.
			owner: selection.length === 1 ? selection[0] : undefined,
		};
	}
	return {
		target: id,
		targets: [{ tag: 'Form', attrs: { ...attributesOf(element), width: String(width), height: String(height) }, object: objectFor(element), layout }],
		change,
		owner: { element, path: id },
	};
}

/** What the Property, Bind and Style tabs edit while Grid cells are selected. Events stay with the Grid. */
function inspectedCells({ selectedGridCells, objectForTag, changeGridCells, datasets }: Design) {
	const chosen = selectedGridCells();
	if (!chosen) {
		return undefined;
	}
	const { grid, model, format, band, cells } = chosen;
	return {
		target: [grid.key, format.id, band, ...cells.map(cell => cell.col + ':' + cell.row)].join(),
		targets: cells.map(({ attrs }): Target => ({ tag: 'Cell', attrs, object: objectForTag('Cell') })),
		change: changeGridCells,
		title: grid.element.id + ' · ' + (cells.length > 1 ? '셀 ' + cells.length + '개' : cellName(cells[0])),
		subcell: cells.length === 1 && cells[0].hasSubcell,
		context: { band, bindColumns: datasets.find(({ id }) => id === model.binddataset)?.columns ?? [], datasets },
	};
}

function CellTitle({ title, subcell }: { title: string; subcell: boolean }) {
	return (
		<span title="Esc 또는 F2로 Grid 선택">
			{title}{subcell && <span className="kv-tag" title="하위 셀이 있는 셀입니다. 하위 셀은 Source에서 수정해 주세요.">subcell</span>}
		</span>
	);
}

/** Cell bindings of a Grid that is selected as a whole. */
function gridBinds({ activeFormatFor, selectGridCells }: Design, item: Component) {
	const format = item.element.tagName === 'Grid' ? activeFormatFor(item) : undefined;
	return format && boundCellsGroup(format, cell => selectGridCells(item, format.id, [cell]));
}

/** Upper half of the right panel: everything about the selected component. */
export function InspectorPane({ collapsed, maximize }: { collapsed: boolean; maximize: Maximize }) {
	const design = useDesign();
	const order = useEditorStore(state => state.view.inspectorTabOrder);
	const updateView = useEditorStore(state => state.setView);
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
		const cells = inspectedCells(design);
		const item = selection.length === 1 ? selection[0] : undefined;
		const panels: Record<InspectorTab, () => ReactNode> = {
			Property: () => (
				<PropertyPanel target={target} targets={targets} item={cells ? undefined : item} enums={enums} files={files} view={view} setView={setView}
					change={change} rename={design.rename} cellContext={cells?.context} {...cells && { target: cells.target, targets: cells.targets, change: cells.change }} />
			),
			Event: () => owner ? (
				<EventPanel target={target} element={owner.element} object={object} view={view} setView={setView}
					change={change} open={name => design.openEvent(owner, name)} />
			) : <EmptyState icon="symbol-event" hint="이벤트는 컴포넌트마다 따로 연결합니다">컴포넌트를 하나만 골라 주세요</EmptyState>,
			Bind: () => item ? (
				<BindPanel key={cells?.target ?? target} xml={xml} form={form.element} item={item} object={object} datasets={datasets}
					cells={cells ? cellBindGroup(cells.targets, cells.context, cells.change) : gridBinds(design, item)} view={view} setView={setView} apply={design.apply} />
			) : <EmptyState icon="link" hint="바인딩은 컴포넌트마다 따로 연결합니다">컴포넌트를 하나만 골라 주세요</EmptyState>,
			Style: () => <StylePanel target={target} targets={targets} change={change} {...cells && { target: cells.target, targets: cells.targets, change: cells.change }}
				enums={enums} files={files} />,
		};
		return (
			<>
				<div className="inspector-target">
					{cells ? <CellTitle title={cells.title} subcell={cells.subcell} /> : <span>{selection.length > 1 ? selection.length + '개 선택' : tag + ' · ' + (item?.element.id ?? form.id)}</span>}
				</div>
				{panels[active]()}
			</>
		);
	}

	const content = form ? body(form) : <EmptyState kind="warning">Source에서 Form의 XML과 크기를 확인해 주세요.</EmptyState>;
	return (
		<div className={clsx('pane', { collapsed })} data-testid="inspector">
			<Tabs order={order} onReorder={inspectorTabOrder => updateView({ inspectorTabOrder })}
				active={active} onActive={tab => useEditorStore.setState({ inspectorTab: tab as InspectorTab })} maximize={maximize}
				items={{ Property: content, Event: content, Bind: content, Style: content }} />
		</div>
	);
}
