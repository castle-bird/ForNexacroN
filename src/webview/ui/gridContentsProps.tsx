import { useState, type JSX } from 'react';
import { clsx } from 'clsx';
import { planAttributes } from '../../core/designEdit';
import { planUpdateBand, planUpdateColumn, planUpdateRow } from '../../core/gridEdit';
import type { GridColumn, GridColumnBand, GridFormat } from '../../core/gridModel';
import type { MetaEnumValue, MetaObject } from '../../core/metainfoTypes';
import type { DatasetSummary } from '../../core/protocol';
import { contentsGroups, mixedValue, sharedClasses, type PropertyField, type PropertyGroup, type Target } from '../design/propertyModel';
import { useEditorStore } from '../store';
import { EmptyState } from './emptyState';
import { cellName } from './gridCellBind';
import { targetCells, targetColumns, targetRows, type AxisTarget, type ContentsTarget } from './gridContentsTarget';
import type { ContentsStep } from './gridMenu';
import { ListCell } from './listCell';
import { ValueCell } from './valueCell';

type Values = Record<string, string | undefined>;
export type ContentsMeta = Partial<Record<'Cell' | 'Column' | 'Row' | 'Band', MetaObject>>;

/** Groups that are open at first. The long lists of each cell editor open when they have a value. */
const mainGroups = ['기본', 'Information', 'Action', 'Appearance', 'Position', 'Misc.', 'Style', '기타'];
const bandOrder: readonly GridColumnBand[] = ['left', 'body', 'right'];

const others = (items: readonly unknown[]) => items.length > 1 ? ` 외 ${items.length - 1}개` : '';

/**
 * Changes several columns. A new band moves a column to the near end of that band, so the ones that go right
 * start with the last and the ones that go left with the first. That keeps their order and the indices of the rest.
 */
function columnSteps(columns: GridColumn[], values: Values): ContentsStep[] {
	const rank = Object.hasOwn(values, 'band') ? bandOrder.indexOf((values.band || 'body') as GridColumnBand) : 0;
	const goesRight = ({ band }: GridColumn) => bandOrder.indexOf(band) < rank;
	return [...columns.filter(goesRight).reverse(), ...columns.filter(column => !goesRight(column))]
		.map(({ index }) => (xml, id) => planUpdateColumn(xml, [], id, index, values));
}

/** What the panel edits: its name, its attributes and the steps of a change. */
function inspect(format: GridFormat, target: ContentsTarget): { title: string; tag: keyof ContentsMeta; attrs: Record<string, string>[]; plan: (values: Values) => ContentsStep[] } | undefined {
	if (target.kind === 'cell') {
		const cells = targetCells(format, target);
		return cells.length ? {
			title: 'Cell · ' + (cells.length > 1 ? `${target.band} ${cells.length}개` : cellName(cells[0])), tag: 'Cell',
			attrs: cells.map(({ attrs, col, row, colspan, rowspan }) =>
				({ ...attrs, col: String(col), row: String(row), colspan: String(colspan), rowspan: String(rowspan) })),
			plan: values => [xml => cells.flatMap(({ path }) => planAttributes(xml, path, 'Cell', values))],
		} : undefined;
	}
	if (target.kind === 'band') {
		const meta = format.bandMeta[target.band];
		return meta && { title: 'Band · ' + target.band, tag: 'Band', attrs: [meta.attrs], plan: values => [(xml, id) => planUpdateBand(xml, [], id, target.band, values)] };
	}
	if (target.kind === 'column') {
		const columns = targetColumns(format, target);
		return columns.length ? {
			title: `Column · col${columns[0].index}${others(columns)}`, tag: 'Column', attrs: columns.map(({ attrs, band }) => ({ ...attrs, band })),
			plan: values => columnSteps(columns, values),
		} : undefined;
	}
	const rows = targetRows(format, target);
	return rows.length ? {
		title: `Row · row${rows[0].index}${others(rows) || ` (${rows[0].band})`}`, tag: 'Row', attrs: rows.map(({ attrs, band }) => ({ ...attrs, band })),
		plan: values => rows.map(({ index }) => (xml, id) => planUpdateRow(xml, [], id, index, values)),
	} : undefined;
}

/** Where the selected columns are after they join another band. */
function movedColumns({ columns }: GridFormat, { indices, anchor }: AxisTarget, band: GridColumnBand): AxisTarget {
	const order = columns.map(column => ({ index: column.index, rank: bandOrder.indexOf(indices.includes(column.index) ? band : column.band) }))
		.sort((a, b) => a.rank - b.rank).map(({ index }) => index);
	return { kind: 'column', indices: indices.map(index => order.indexOf(index)).sort((a, b) => a - b), anchor: order.indexOf(anchor) };
}

function filterGroups(groups: PropertyGroup[], query: string) {
	const terms = query.toLowerCase().split(/[\s,]+/).filter(Boolean);
	return !terms.length ? groups : groups.map(({ name, fields }) => ({
		name, fields: fields.filter(field => terms.some(term => field.name.toLowerCase().includes(term))),
	})).filter(({ fields }) => fields.length);
}

export function GridContentsProps({ format, target, metaObjects, enums, datasets, binddataset, edit, select }: {
	format?: GridFormat;
	target?: ContentsTarget;
	metaObjects: ContentsMeta;
	enums?: Record<string, MetaEnumValue[]>;
	datasets: readonly DatasetSummary[];
	binddataset: string;
	edit: (...steps: ContentsStep[]) => GridFormat | undefined;
	select: (target?: ContentsTarget) => void;
}): JSX.Element {
	const files = useEditorStore(state => state.styles);
	const [sorted, setSorted] = useState(false);
	const [query, setQuery] = useState('');
	const [folds, setFolds] = useState<Record<string, boolean>>({});
	const [active, setActive] = useState('');
	const inspected = format && target && inspect(format, target);
	if (!format || !target || !inspected) {
		return <div className="gce-props"><EmptyState icon="inspect" hint="열·행·밴드 머리글도 고를 수 있습니다">셀을 선택해 주세요</EmptyState></div>;
	}
	const { title, tag, attrs, plan } = inspected;
	const targets = attrs.map((entry): Target => ({ tag, attrs: entry, object: metaObjects[tag] }));
	const bindColumns = datasets.find(({ id }) => id === binddataset)?.columns ?? [];
	const all = contentsGroups(targets, enums, target.kind === 'cell' ? { band: target.band, bindColumns, datasets } : undefined);
	const groups = filterGroups(sorted ? [{ name: '', fields: all.flatMap(({ fields }) => fields).sort((a, b) => a.name.localeCompare(b.name)) }] : all, query);
	const described = all.flatMap(({ fields }) => fields).find(({ name }) => name === active);

	function change(name: string, value: string) {
		const next = edit(...plan({ [name]: value || undefined }));
		if (next && format && target?.kind === 'column' && name === 'band') {
			select(movedColumns(format, target, (value || 'body') as GridColumnBand));
		}
	}

	function cell({ name, value, mixed, fallback, options, readonly }: PropertyField) {
		if (readonly) {
			return <div className="value locked" role="textbox" aria-label={name} aria-readonly tabIndex={0} title="구조를 바꾸면 함께 바뀌는 값입니다.">{mixed ? mixedValue : value}</div>;
		}
		const commit = (next: string) => change(name, next);
		if (tag === 'Column' && name === 'band') {
			return <ListCell label={name} value={value} placeholder={mixed ? mixedValue : undefined} options={options ?? []} commit={commit} />;
		}
		const words = name === 'cssclass';
		return (
			<ValueCell label={name} value={value} placeholder={mixed ? mixedValue : fallback} words={words} options={words ? sharedClasses(files, targets) : options} commit={commit}
				validate={next => name === 'size' && !/^\d*$/.test(next) ? '0 이상의 정수를 입력해 주세요.' : undefined} />
		);
	}

	const isOpen = ({ name, fields }: PropertyGroup) => !name || !!query || (folds[name] ?? (mainGroups.includes(name) || fields.some(field => field.value || field.mixed)));
	// A new target closes the cell that is being edited.
	const key = [format.id, tag, ...attrs.map(entry => `${entry.row},${entry.col}`), JSON.stringify(target)].join();
	return (
		<div className="gce-props" data-testid="grid-contents-props">
			<div className="gce-props-title">{title}</div>
			<div className="gce-props-tools">
				<button type="button" className={clsx('icon codicon codicon-group-by-ref-type', { active: !sorted })} title="그룹별" aria-label="그룹별" aria-pressed={!sorted} onClick={() => setSorted(false)} />
				<button type="button" className={clsx('icon codicon codicon-sort-precedence', { active: sorted })} title="가나다순" aria-label="가나다순" aria-pressed={sorted} onClick={() => setSorted(true)} />
				<input type="search" aria-label="속성 검색" placeholder="속성 검색" value={query} onChange={event => setQuery(event.target.value)}
					onKeyDown={event => {
						if (event.key === 'Escape' && query) {
							event.stopPropagation();
							setQuery('');
						}
					}} />
			</div>
			<div className="gce-props-body">
				{!groups.length && <EmptyState kind="search" hint="Esc로 검색을 지울 수 있습니다">검색 결과 없음</EmptyState>}
				<table key={key} className="kv">
					<colgroup><col className="col-key" /><col /></colgroup>
					{groups.map(group => (
						<tbody key={group.name}>
							{group.name && all.length > 1 && (
								<tr className="category" onClick={() => setFolds({ ...folds, [group.name]: !isOpen(group) })}>
									<th colSpan={2}>
										<button type="button" aria-expanded={isOpen(group)}>
											<span className={clsx('chevron codicon', isOpen(group) ? 'codicon-chevron-down' : 'codicon-chevron-right')} />{group.name}
										</button>
									</th>
								</tr>
							)}
							{isOpen(group) && group.fields.map(field => (
								<tr key={field.name} data-row={field.name} className={clsx({ set: field.value || field.mixed, active: field.name === active })}
									onClick={() => setActive(field.name)} onFocus={() => setActive(field.name)}>
									<td title={field.name}>{field.name}</td>
									<td>{cell(field)}</td>
								</tr>
							))}
						</tbody>
					))}
				</table>
			</div>
			<div className="gce-description" aria-live="polite">
				{described ? <><strong>{described.name}</strong>{described.description ?? 'SDK 설명이 없습니다.'}</> : '속성을 고르면 설명이 표시됩니다.'}
			</div>
		</div>
	);
}
