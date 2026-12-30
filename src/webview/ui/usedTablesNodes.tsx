// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesNodes.tsx).
// ERD 박스: 테이블·메모·그룹 틀. 화면 전체 선택·끌기·클립보드는 usedTablesDiagram이 맡는다
import type { MouseEvent } from 'react';
import { Handle, NodeResizer, type NodeProps } from '@xyflow/react';
import { clsx } from 'clsx';
import { CRUD, type CrudKey, type UsedColumn, type UsedTable } from '../../core/tables';
import { boxOf, ShapeBox, SIDES } from './usedTablesCards';
import { Field, MemoInput, useDiagram } from './usedTablesField';
import { editItem, editTable, fieldKey, insertColumn, mixedKeys, shownColumns, type GroupNode, type MemoNode, type TableNode } from './usedTablesModel';

/** 컬럼 타입 칸에서 고를 값(PostgreSQL 자주 쓰는 것). 목록에 없는 것도 그대로 입력 가능 */
const PG_TYPES = ['VARCHAR(20)', 'VARCHAR(50)', 'VARCHAR(100)', 'VARCHAR(255)', 'CHAR(1)', 'TEXT', 'SMALLINT', 'INTEGER', 'BIGINT', 'NUMERIC', 'NUMERIC(10,2)',
	'SERIAL', 'BIGSERIAL', 'BOOLEAN', 'DATE', 'TIME', 'TIMESTAMP', 'TIMESTAMPTZ', 'UUID', 'JSONB', 'BYTEA'];
/** 테이블 박스의 Tab 순서: 이름 → 설명 → 보이는 컬럼마다 이름·설명·타입 */
const tableFields = (t: UsedTable) => [fieldKey(t.id, 'name'), fieldKey(t.id, 'desc'), ...shownColumns(t).flatMap(c => ['name', 'desc', 'type'].map(f => fieldKey(t.id, `${c.id}.${f}`)))];

const Handles = () => SIDES.map(([side, position]) => <Handle key={side} type="source" position={position} id={side} />);

/** 테이블 하나를 고치는 함수들 */
function useTableEdit(id: string) {
	const { edit, setEditing } = useDiagram();
	const setColumn = (cid: string, patch: Partial<UsedColumn>) => editTable(edit, id, t => ({ ...t, columns: t.columns.map(c => c.id === cid ? { ...c, ...patch } : c) }));
	return {
		set: (patch: Partial<UsedTable>) => editTable(edit, id, t => ({ ...t, ...patch })),
		setColumn,
		/** 컬럼 추가: 바로 이름 입력 */
		addColumn: (after?: string) => setEditing(insertColumn(edit, id, after)),
		moveColumn: (cid: string, by: -1 | 1) => editTable(edit, id, t => {
			const columns = [...t.columns], from = columns.findIndex(c => c.id === cid), to = from + by;
			if (from < 0 || !columns[to]) { return t; }
			[columns[from], columns[to]] = [columns[to], columns[from]];
			return { ...t, columns };
		}),
		removeColumn: (cid: string) => editTable(edit, id, t => ({ ...t, columns: t.columns.filter(c => c.id !== cid) })),
		toggleCrud: (key: CrudKey) => editTable(edit, id, t => ({ ...t, crud: CRUD.map(([k]) => k).filter(k => (k === key) !== t.crud.includes(k)) })),
	};
}
type TableEdit = ReturnType<typeof useTableEdit>;

function ColumnRow({ table: t, column: c, index, last, fields, actions }: { table: UsedTable; column: UsedColumn; index: number; last?: boolean; fields: string[]; actions: TableEdit }) {
	const { openMenu } = useDiagram();
	const { setColumn, addColumn, moveColumn, removeColumn } = actions;
	const nth = `${index + 1}번 컬럼`, key = (name: string) => fieldKey(t.id, `${c.id}.${name}`), pkLabel = c.pk ? 'PK 해제' : 'PK로 지정';
	const onMenu = (e: MouseEvent) => {
		e.stopPropagation();
		openMenu(e, [
			{ label: '아래에 컬럼 추가', run: () => addColumn(c.id) },
			{ label: pkLabel, run: () => setColumn(c.id, { pk: !c.pk }) },
			'separator',
			{ label: '위로', run: () => moveColumn(c.id, -1), disabled: t.columns[0]?.id === c.id },
			{ label: '아래로', run: () => moveColumn(c.id, 1), disabled: t.columns.at(-1)?.id === c.id },
			'separator',
			{ label: `컬럼 삭제${c.name ? ` (${c.name})` : ''}`, run: () => removeColumn(c.id) },
		]);
	};
	return <li className={clsx({ pk: c.pk, last })} onContextMenu={onMenu}>
		<button type="button" className="key nodrag" title={pkLabel} aria-label={`${c.name || nth} PK`} aria-pressed={c.pk} onClick={() => setColumn(c.id, { pk: !c.pk })}>PK</button>
		<Field k={key('name')} value={c.name} placeholder="column" className="col-name" fields={fields} onCommit={name => setColumn(c.id, { name })} label={nth} />
		<Field k={key('desc')} value={c.desc} placeholder="설명" className="col-desc" fields={fields} onCommit={desc => setColumn(c.id, { desc })} label={`${nth} 설명`} />
		<Field k={key('type')} value={c.type} placeholder="TYPE" className="col-type" fields={fields} onCommit={type => setColumn(c.id, { type })} label={`${nth} 타입`} options={PG_TYPES}
			onTabEnd={() => addColumn()} />
		<button type="button" className="col-remove nodrag codicon codicon-close" title="컬럼 삭제" aria-label={`${nth} 삭제`} onClick={() => removeColumn(c.id)} />
	</li>;
}

function TableBox({ id, data, selected }: NodeProps<TableNode>) {
	const { editing } = useDiagram();
	const actions = useTableEdit(id);
	const t = data.table, columns = shownColumns(t), fields = tableFields(t), name = t.name || '테이블', mixed = mixedKeys(t);
	const { set, toggleCrud, addColumn } = actions;
	return <div className={clsx('used-table-node', t.color && `colored note-${t.color}`, { selected, dim: data.dim })}>
		<Handles />
		<div className="head">
			<Field k={fieldKey(id, 'name')} value={t.name} placeholder="TABLE_NAME" className="name" fields={fields} onCommit={v => set({ name: v })} label={`${name} 테이블 이름`} />
			{(t.desc || selected || editing === fieldKey(id, 'desc')) &&
				<Field k={fieldKey(id, 'desc')} value={t.desc} placeholder="설명" className="desc" fields={fields} onCommit={desc => set({ desc })} label={`${name} 설명`} />}
			{(selected || t.crud.length > 0) && <div className="crud">{CRUD.filter(([k]) => selected || t.crud.includes(k)).map(([k, label]) => selected
				? <button key={k} type="button" className={`nodrag crud-${k}`} aria-pressed={t.crud.includes(k)} aria-label={`${name} ${label}`} onClick={() => toggleCrud(k)}>{label}</button>
				: <span key={k} className={`crud-${k}`}>{label}</span>)}</div>}
		</div>
		{columns.length > 0 && <ul className="columns">
			{columns.map((c, i) => <ColumnRow key={c.id} table={t} column={c} index={i} last={c.pk && columns[i + 1] && !columns[i + 1].pk} fields={fields} actions={actions} />)}
		</ul>}
		{(selected || mixed) && <div className="foot">
			{selected && <button type="button" className="nodrag add-column" onClick={() => addColumn()}><span className="codicon codicon-add" aria-hidden="true" />컬럼 추가</button>}
			{/* PK와 일반 컬럼이 다 있을 때만: PK만 보기 ↔ 전체 */}
			{mixed && <button type="button" className="nodrag columns-toggle" onClick={() => set({ keysOnly: !t.keysOnly })}>
				{t.keysOnly ? `컬럼 ${t.columns.length - columns.length}개 더 보기` : 'PK만 보기'}</button>}
		</div>}
	</div>;
}

/** 메모지: 더블클릭하면 여러 줄 입력. 끝 손잡이로 크기 */
function MemoBox({ id, data, selected }: NodeProps<MemoNode>) {
	const { edit, editing, setEditing } = useDiagram();
	const m = data.memo, k = fieldKey(id, 'text');
	return <>
		<NodeResizer isVisible={selected} minWidth={100} minHeight={48} onResizeEnd={(_, p) => editItem(edit, 'memos', id, x => ({ ...x, ...boxOf(p) }))} />
		<Handles />
		<div className={clsx('used-memo', `note-${m.color}`, { selected, dim: data.dim })} onDoubleClick={() => setEditing(k)}>
			{editing === k ? <MemoInput k={k} value={m.text} onCommit={text => editItem(edit, 'memos', id, x => ({ ...x, text }))} />
				: <div className={clsx('memo-text', !m.text && 'placeholder')}>{m.text || '더블클릭해 메모 입력'}</div>}
		</div>
	</>;
}

/** 그룹 틀: 왼쪽 위(제목과 그 둘레)를 잡고 끌면 안에 든 것도 같이 움직인다. 틀 안 빈 곳은 그림 바닥처럼(끌어서 고르기·선 클릭) */
function GroupBox({ id, data, selected }: NodeProps<GroupNode>) {
	const { edit } = useDiagram();
	const g = data.group;
	return <>
		<NodeResizer isVisible={selected} minWidth={160} minHeight={96} onResizeEnd={(_, p) => editItem(edit, 'groups', id, x => ({ ...x, ...boxOf(p) }))} />
		<div className={clsx('used-group', `note-${g.color}`, { selected })}>
			<div className="group-handle"><div className="group-title"><span className="codicon codicon-layers" aria-hidden="true" />
				<Field k={fieldKey(id, 'title')} value={g.title} placeholder="그룹 이름" onCommit={title => editItem(edit, 'groups', id, x => ({ ...x, title }))} label="그룹 이름" />
			</div></div>
		</div>
	</>;
}

export const NODE_TYPES = { table: TableBox, memo: MemoBox, 'group-frame': GroupBox, shape: ShapeBox };
