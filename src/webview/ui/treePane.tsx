import { clsx } from 'clsx';
import { useDesign } from '../design/designContext';
import { useEditorStore } from '../store';
import { EmptyState } from './emptyState';
import { ObjectList } from './objectList';
import { Outline } from './outline';
import { Tabs, type Maximize } from './tabs';
import { useFold, type Fold } from './treeFold';

function FoldButtons({ fold }: { fold: Fold }) {
	return (
		<>
			<button type="button" className="icon codicon codicon-expand-all" title="모두 펼치기" aria-label="모두 펼치기" onClick={() => fold.setAll(true)} />
			<button type="button" className="icon codicon codicon-collapse-all" title="모두 접기" aria-label="모두 접기" onClick={() => fold.setAll(false)} />
		</>
	);
}

/** Lower half of the right panel: the component tree and the Datasets of the form. */
export function TreePane({ collapsed, maximize }: { collapsed: boolean; maximize: Maximize }) {
	const { form, addDataset } = useDesign();
	const order = useEditorStore(state => state.view.treeTabOrder);
	const setView = useEditorStore(state => state.setView);
	const outlineFold = useFold(true);
	const objectsFold = useFold(false);
	const empty = <EmptyState kind="warning">Form을 읽을 수 없습니다.</EmptyState>;
	return (
		<div className={clsx('pane', { collapsed })} data-testid="trees">
			<Tabs order={order} onReorder={treeTabOrder => setView({ treeTabOrder })} keepMounted={['Outline', 'Objects']} maximize={maximize} items={{
				Outline: form ? <Outline form={form} fold={outlineFold} /> : empty,
				Objects: form ? <ObjectList form={form} fold={objectsFold} /> : empty,
			}} actions={collapsed || !form ? {} : {
				Outline: <FoldButtons fold={outlineFold} />,
				Objects: (
					<>
						<button type="button" className="icon codicon codicon-add" title="Dataset 추가" aria-label="Dataset 추가" onClick={addDataset} />
						<FoldButtons fold={objectsFold} />
					</>
				),
			}} />
		</div>
	);
}
