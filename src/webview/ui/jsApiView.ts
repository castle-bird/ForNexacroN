// From ForWebsquare5 2d25d28 (src/webview/ui/jsApiPane.tsx).
import { useState } from 'react';

/** `open` applies to every group except the ones in `toggled`. */
interface Fold { open: boolean; toggled: readonly string[] }

const flip = ({ open, toggled }: Fold, key: string): Fold =>
	({ open, toggled: toggled.includes(key) ? toggled.filter(item => item !== key) : [...toggled, key] });

/**
 * View state of the JS API panel. The Script tab keeps it, so it survives closing the panel.
 * A search starts with every group open. Clearing it brings back the groups as they were.
 */
export function useJsApiView() {
	const [query, setQuery] = useState('');
	/** Key of the row whose card is open. */
	const [selected, setSelected] = useState<string>();
	const [browse, setBrowse] = useState<Fold>({ open: false, toggled: [] });
	const [search, setSearch] = useState<Fold>({ open: true, toggled: [] });
	const searching = Boolean(query.trim());
	const fold = searching ? search : browse;
	const setFold = searching ? setSearch : setBrowse;
	return {
		query, selected, setSelected,
		isOpen: (key: string) => fold.toggled.includes(key) !== fold.open,
		toggle: (key: string) => setFold(flip(fold, key)),
		setAll: (open: boolean) => setFold({ open, toggled: [] }),
		search: (next: string) => {
			setSearch({ open: true, toggled: [] });
			setQuery(next);
		},
	};
}

export type JsApiView = ReturnType<typeof useJsApiView>;
