import type { KeyboardEvent } from 'react';
import { useEditorStore } from '../store';
import { useRowDrag } from './rowDrag';

/** Favourites shared by every screen, in the order the user gave them. */
export function useFavorites(setting: 'paletteFavorites' | 'jsApiFavorites') {
	const keys = useEditorStore(state => state.view[setting]);
	const save = (next: string[]) => useEditorStore.getState().setView({ [setting]: next });
	const { handleProps, rowProps, dropClass } = useRowDrag<{ uid: string }>(update => {
		const current = useEditorStore.getState().view[setting].map(uid => ({ uid }));
		const next = typeof update === 'function' ? update(current) : update;
		if (next !== current) {
			save(next.map(row => row.uid));
		}
	});
	return {
		keys, rowProps, dropClass,
		toggle: (key: string) => save(keys.includes(key) ? keys.filter(item => item !== key) : [...keys, key]),
		/** `shown` are the favourites that are visible now: ↑↓ swaps with the neighbour the user sees. */
		handleProps: (key: string, shown: string[]) => ({
			...handleProps(key),
			onKeyDown: (event: KeyboardEvent) => {
				if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
				const other = shown[shown.indexOf(key) + (event.key === 'ArrowUp' ? -1 : 1)];
				if (other) {
					save(keys.map(item => item === key ? other : item === other ? key : item));
				}
			},
		}),
	};
}
