import { useMemo, useState } from 'react';
import { datasetNodes, innerDataset } from './datasetTools';
import { findItem, type FormModel } from './formModel';

/** Which Dataset the window shows. `owner` is the key of the component that a list is written in.
 * It follows the Dataset when its ID changes, here, in Source or by Undo. */
export function useOpenDataset(form: FormModel | undefined) {
	const [opened, setOpened] = useState<{ id: string; owner?: string; time: number }>();
	const ids = useMemo(() => form && datasetNodes(form.element).map(node => node.id), [form]);
	const [known, setKnown] = useState(ids);
	// Adjusting the state while rendering keeps the window mounted, with its place and size.
	if (ids && ids !== known) {
		setKnown(ids);
		if (opened?.owner) {
			if (!innerDataset(findItem(form!.items, opened.owner)?.element)) {
				setOpened(undefined);
			}
		} else if (known && opened && !ids.includes(opened.id)) {
			const next = ids.length === known.length ? ids[known.indexOf(opened.id)] : undefined;
			setOpened(next === undefined || known.includes(next) ? undefined : { ...opened, id: next });
		}
	}
	return {
		opened,
		openDataset: (id?: string, owner?: string) => setOpened(id === undefined ? undefined : { id, owner, time: performance.now() }),
	};
}
