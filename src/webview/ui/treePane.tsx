import { clsx } from 'clsx';
import { newDataset } from '../design/datasetTools';
import { useDesign } from '../design/designContext';
import { ObjectList } from './datasets';
import { EmptyState } from './emptyState';
import { Outline } from './outline';
import { Tabs, type Maximize } from './tabs';

/** Lower half of the right panel: the component tree and the Datasets of the form. */
export function TreePane({ collapsed, maximize }: { collapsed: boolean; maximize: Maximize }) {
	const { xml, form, globals, selected, reveal, apply, setEditing } = useDesign();
	const empty = <EmptyState kind="warning">Form을 읽을 수 없습니다.</EmptyState>;
	return (
		<div className={clsx('pane', { collapsed })} data-testid="trees">
			<Tabs maximize={maximize} items={{
				Outline: form ? <Outline form={form.element} items={form.items} selected={selected} select={reveal} /> : empty,
				Objects: form ? (
					<ObjectList form={form.element} globals={globals} open={setEditing} add={() => {
						if (apply(newDataset(xml, form.element))) {
							setEditing(form.element.querySelectorAll(':scope > Objects > Dataset').length);
						}
					}} />
				) : empty,
			}} />
		</div>
	);
}
