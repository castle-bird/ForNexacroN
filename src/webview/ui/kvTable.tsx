// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/properties.tsx).
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { EmptyState } from './emptyState';
import { HelpPopup, type Help } from './helpPopup';
import { capturePointer } from './pointerCapture';

export interface KvRow {
	name: string;
	/** Shown in the Key column instead of the name. */
	label?: ReactNode;
	/** Text that the Value search looks at. */
	text: string;
	/** Written in the XML, so it stands out from the defaults. */
	set: boolean;
	description?: string;
	cell: ReactNode;
}

export interface KvGroup {
	name: string;
	rows: KvRow[];
}

/** Kept by the pane so that it survives a new selection and a tab change. */
export interface KvView {
	field: 'name' | 'text';
	query: string;
	keyWidth?: number;
	folded: string[];
}

export const defaultKvView: KvView = { field: 'name', query: '', folded: [] };

interface TableProps {
	groups: KvGroup[];
	view: KvView;
	setView: (view: KvView) => void;
}

/** Spaces and commas separate terms, and each term can be a regular expression. */
function matcher(query: string) {
	const terms = query.split(/[\s,]+/).filter(Boolean).map(term => {
		try {
			return new RegExp(term, 'i');
		} catch {
			return new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
		}
	});
	return terms.length ? (text = '') => terms.some(term => term.test(text)) : undefined;
}

function filterRows(groups: KvGroup[], test: (row: KvRow) => boolean) {
	return groups.map(group => ({ ...group, rows: group.rows.filter(test) })).filter(group => group.rows.length);
}

function search(groups: KvGroup[], { field, query }: KvView) {
	const match = matcher(query);
	if (!match) {
		return groups;
	}
	const found = filterRows(groups, row => match(row[field]));
	// Names win. Descriptions only help when the user does not know the name.
	return found.length || field === 'text' ? found : filterRows(groups, row => match(row.description));
}

export function SearchTable({ target, hint, ...table }: TableProps & {
	/** What the rows describe. A new target closes the cell that is being edited. */
	target: string;
	hint: string;
}) {
	const { groups, view, setView } = table;
	const found = search(groups, view);
	return (
		<>
			<div className="kv-search">
				<select aria-label="검색 대상" value={view.field} onChange={event => setView({ ...view, field: event.target.value as KvView['field'] })}>
					<option value="name">Key</option>
					<option value="text">Value</option>
				</select>
				<input type="search" aria-label={hint} placeholder="공백·쉼표로 여러 개, 정규식 가능" value={view.query}
					onChange={event => setView({ ...view, query: event.target.value })}
					onKeyDown={event => event.key === 'Escape' && setView({ ...view, query: '' })} />
			</div>
			{found.length
				? <KvTable key={target} {...table} groups={found} headers={groups.length > 1} />
				: <EmptyState kind="search" hint="Esc로 검색을 지울 수 있습니다">검색 결과 없음</EmptyState>}
		</>
	);
}

export function KvTable({ groups, view, setView, headers }: TableProps & { headers: boolean }) {
	const [help, setHelp] = useState<Help>();
	const [fading, setFading] = useState(false);
	const explain = (title: string, text: string, anchor: HTMLElement) => {
		setFading(false);
		setHelp({ title, text, anchor });
	};
	const isOpen = (name: string) => !!view.query || !view.folded.includes(name);
	const toggle = (name: string) => setView({
		...view, folded: view.folded.includes(name) ? view.folded.filter(other => other !== name) : [...view.folded, name],
	});
	return (
		<div className="kv-wrap" style={{ '--key-width': view.keyWidth && view.keyWidth + 'px' } as CSSProperties}
			onMouseLeave={() => setFading(true)} onMouseEnter={() => setFading(false)}>
			<table className="kv">
				<colgroup><col className="col-key" /><col /></colgroup>
				<thead><tr><th>Key</th><th>Value</th></tr></thead>
				{groups.map(group => (
					<tbody key={group.name}>
						{headers && (
							<tr className="category" onClick={() => toggle(group.name)}>
								<th colSpan={2}>
									<button type="button" aria-expanded={isOpen(group.name)}>
										<span className={clsx('chevron codicon', isOpen(group.name) ? 'codicon-chevron-down' : 'codicon-chevron-right')} />
										{group.name}
									</button>
								</th>
							</tr>
						)}
						{isOpen(group.name) && group.rows.map(({ name, label, set, description, cell }) => (
							<tr key={name} data-row={name} className={clsx({ set })} onKeyDown={event => {
								if (event.key === 'F1' && description) {
									event.preventDefault();
									event.stopPropagation();
									explain(name, description, event.currentTarget.cells[0]);
								}
							}}>
								<td className={clsx('key', { 'has-help': description })} title={label ? undefined : name}
									onClick={event => description && explain(name, description, event.currentTarget)}>{label ?? name}</td>
								<td>{cell}</td>
							</tr>
						))}
					</tbody>
				))}
			</table>
			<ColumnResizer resize={keyWidth => setView({ ...view, keyWidth })} />
			{help && <HelpPopup help={help} fading={fading} close={() => setHelp(undefined)} />}
		</div>
	);
}

function ColumnResizer({ resize }: { resize: (width: number) => void }) {
	const drag = useRef<{ x: number; width: number; max: number }>(undefined);
	return (
		<div className="col-resizer"
			onPointerDown={event => {
				const table = event.currentTarget.parentElement!.querySelector('table')!;
				drag.current = { x: event.clientX, width: table.querySelector('th')!.offsetWidth, max: table.offsetWidth - 60 };
				capturePointer(event);
			}}
			onPointerMove={event => {
				const { current } = drag;
				if (current) {
					resize(Math.min(current.max, Math.max(60, current.width + event.clientX - current.x)));
				}
			}}
			onPointerUp={() => drag.current = undefined}
			onPointerCancel={() => drag.current = undefined} />
	);
}
