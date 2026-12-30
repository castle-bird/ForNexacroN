import { useRef, useState, type CSSProperties } from 'react';
import type { GridCell } from '../../core/gridModel';

/** A text input over a tab or a cell. Enter and blur save once, Esc cancels. `commit` returns false to keep the input open. */
export function InlineInput({ label, value, commit, close }: {
	label: string;
	value: string;
	commit: (value: string) => boolean;
	close: (byKey: boolean) => void;
}) {
	const [draft, setDraft] = useState(value);
	const done = useRef(false);
	function finish(save: boolean, byKey: boolean) {
		if (done.current || (save && draft !== value && !commit(draft) && byKey)) {
			return;
		}
		done.current = true;
		close(byKey);
	}
	return (
		<input type="text" className="gce-inline" autoFocus spellCheck={false} aria-label={label} value={draft}
			onChange={event => setDraft(event.target.value)} onFocus={event => event.currentTarget.select()} onBlur={() => finish(true, false)}
			onKeyDown={event => {
				event.stopPropagation();
				if (event.key === 'Escape') {
					event.preventDefault();
					finish(false, true);
				} else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
					event.preventDefault();
					finish(true, true);
				}
			}} />
	);
}

export function cellStyle({ attrs }: GridCell): CSSProperties {
	return { textAlign: (attrs.textAlign || undefined) as CSSProperties['textAlign'], color: attrs.color || undefined, background: attrs.background || undefined };
}

/** The text of the cell, without truncating it for extra type pills. */
export function CellText({ cell: { attrs }, height }: { cell: GridCell; height: number }) {
	const { text = '', expr } = attrs;
	return (
		<div className="gce-text" style={{ maxHeight: Math.max(0, height - 1) }}>
			<span className={text.startsWith('bind:') ? 'gce-bind' : undefined}>{text || (expr && 'expr:' + expr)}</span>
		</div>
	);
}
