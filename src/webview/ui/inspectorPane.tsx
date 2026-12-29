import { clsx } from 'clsx';
import { inspectable } from '../design/components';
import { useDesign } from '../design/designContext';
import { openFile } from '../navigation';
import { useEditorStore, type InspectorTab } from '../store';
import { BindPanel } from './bindPanel';
import { EmptyState } from './emptyState';
import { EventPanel } from './eventPanel';
import { PropertyPanel } from './propertyPanel';
import { StylePanel } from './stylePanel';
import { Tabs, type Maximize } from './tabs';

/** Upper half of the right panel: everything about the selected component. */
export function InspectorPane({ collapsed, maximize }: { collapsed: boolean; maximize: Maximize }) {
	const design = useDesign();
	const active = useEditorStore(state => state.inspectorTab);
	const meta = useEditorStore(state => state.meta);
	const styles = useEditorStore(state => state.styles);
	const { xml, form, selection, active: item, datasets } = design;
	const shown = form && item && selection.length === 1 && inspectable(item.element.tagName);
	const object = item && design.objectFor(item.element);
	const items: Record<InspectorTab, React.ReactNode> = {
		Property: shown && (
			<PropertyPanel key={item.key} item={item} object={object} enums={meta?.enums} change={values => design.change(item, values)}
				rename={id => design.rename(item, id)} addPage={() => design.addPage(item)} open={openFile} />
		),
		Event: shown && <EventPanel key={item.key} element={item.element} object={object} open={name => design.openEvent(item, name)} />,
		Bind: shown && <BindPanel key={item.key} xml={xml} form={form.element} item={item} datasets={datasets} apply={design.apply} />,
		Style: shown && (
			<StylePanel key={item.key} item={item} object={object} enums={meta?.enums} files={styles}
				change={values => design.change(item, values)} open={openFile} />
		),
	};
	const empty = selection.length > 1
		? <EmptyState icon="inspect">{selection.length}개 선택</EmptyState>
		: <EmptyState icon="inspect" hint="Design이나 Outline에서 고르면 여기에 표시됩니다">선택한 컴포넌트 없음</EmptyState>;
	return (
		<div className={clsx('pane', { collapsed })} data-testid="inspector">
			<Tabs active={active} onActive={tab => useEditorStore.setState({ inspectorTab: tab as InspectorTab })} maximize={maximize}
				items={shown ? items : Object.fromEntries(Object.keys(items).map(tab => [tab, empty]))} />
		</div>
	);
}
