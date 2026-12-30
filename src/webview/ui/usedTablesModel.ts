// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesDiagram.tsx, usedTablesNodes.tsx).
// ERD 데이터(core/tables.ts)와 React Flow 노드·선 사이의 변환, 데이터 한 군데를 고치는 함수
import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { NoteColor, TableColor, TableLink, UsedColumn, UsedGroup, UsedMemo, UsedShape, UsedTable, UsedTables } from '../../core/tables';
import type { Edit } from './usedTablesData';

export type TableNode = Node<{ table: UsedTable; dim?: boolean }, 'table'>;
export type MemoNode = Node<{ memo: UsedMemo; dim?: boolean }, 'memo'>;
export type GroupNode = Node<{ group: UsedGroup }, 'group-frame'>;
export type ShapeNode = Node<{ shape: UsedShape; dim?: boolean }, 'shape'>;
export type FlowNode = TableNode | MemoNode | GroupNode | ShapeNode;
export type LinkEdge = Edge<{ link: TableLink }, 'link'>;

export const newId = () => crypto.randomUUID();
/** 편집칸을 가리키는 값 */
export const fieldKey = (id: string, field: string) => `${id}:${field}`;
/** 그림 박스에 보이는 컬럼: PK 먼저. PK만 보기면 PK만(PK가 없으면 다) */
export const shownColumns = (t: UsedTable) => [...t.columns.filter(c => c.pk), ...t.keysOnly && t.columns.some(c => c.pk) ? [] : t.columns.filter(c => !c.pk)];
/** PK와 일반 컬럼이 다 있음(그때만 PK만 보기 ↔ 전체) */
export const mixedKeys = (t: UsedTable) => t.columns.some(c => c.pk) && t.columns.some(c => !c.pk);

type Items = Pick<UsedTables, 'tables' | 'memos' | 'groups' | 'shapes'>;
/** 테이블·메모·그룹·도형 하나 고치기 */
export const editItem = <K extends keyof Items>(edit: Edit, key: K, id: string, fn: (item: Items[K][number]) => Items[K][number]) =>
	edit(d => ({ ...d, [key]: (d[key] as Items[K][number][]).map(x => x.id === id ? fn(x) : x) }));
export const editTable = (edit: Edit, id: string, fn: (t: UsedTable) => UsedTable) => editItem(edit, 'tables', id, fn);

/** 컬럼 추가(after 뒤, 없으면 끝). PK만 보기면 풀어서 보이게. 새 컬럼 이름 칸 key를 돌려준다 */
export function insertColumn(edit: Edit, id: string, after?: string) {
	const column: UsedColumn = { id: newId(), name: '', desc: '', type: '', pk: false };
	editTable(edit, id, t => {
		const at = after ? t.columns.findIndex(o => o.id === after) + 1 : t.columns.length;
		return { ...t, keysOnly: false, columns: [...t.columns.slice(0, at), column, ...t.columns.slice(at)] };
	});
	return fieldKey(id, `${column.id}.name`);
}

/** 선 id: 두 끝 id를 `>`로 잇는다. 사람이 고친 JSON의 id에 `>`가 있어도 다른 선과 겹치지 않게 끝마다 인코딩한다 */
export const linkId = (l: TableLink) => `${encodeURIComponent(l.from)}>${encodeURIComponent(l.to)}`;
export const editLink = (edit: Edit, id: string, patch: Partial<TableLink>) =>
	edit(d => ({ ...d, links: d.links.map(l => linkId(l) === id ? { ...l, ...patch } : l) }));

/** 박스마다 fn을 적용한다. 바뀐 것이 없으면 받은 데이터를 그대로 돌려줘 되돌리기 기록이 늘지 않는다 */
export function mapItems(d: UsedTables, fn: <T extends { id: string; x: number; y: number }>(item: T) => T): UsedTables {
	const next = { ...d, tables: d.tables.map(fn), memos: d.memos.map(fn), groups: d.groups.map(fn), shapes: d.shapes.map(fn) };
	const same = <T>(a: T[], b: T[]) => a.every((x, i) => x === b[i]);
	return same(next.tables, d.tables) && same(next.memos, d.memos) && same(next.groups, d.groups) && same(next.shapes, d.shapes) ? d : next;
}

/** ids의 박스·선과 그 박스에 이어진 선을 지운다 */
export function removeItems(d: UsedTables, ids: ReadonlySet<string>): UsedTables {
	const kept = <T extends { id: string }>(items: T[]) => items.filter(item => !ids.has(item.id));
	return {
		tables: kept(d.tables), memos: kept(d.memos), groups: kept(d.groups), shapes: kept(d.shapes),
		links: d.links.filter(l => !ids.has(linkId(l)) && !ids.has(l.from) && !ids.has(l.to)),
	};
}

/** 고른 것 모두 같은 색. '기본'은 테이블만(메모·그룹·도형은 기본 색이 없어 그대로) */
export function paintItems(d: UsedTables, ids: ReadonlySet<string>, color: TableColor): UsedTables {
	const note = <T extends { id: string; color: NoteColor }>(x: T): T => color && ids.has(x.id) && x.color !== color ? { ...x, color } : x;
	return { ...d, tables: d.tables.map(t => ids.has(t.id) && t.color !== color ? { ...t, color } : t), memos: d.memos.map(note), groups: d.groups.map(note), shapes: d.shapes.map(note) };
}

/** select가 있으면 그것만 고르고, 없으면 지금 선택을 유지한다 */
export function toNodes(d: UsedTables, current: FlowNode[], select?: ReadonlySet<string>): FlowNode[] {
	const old = new Map(current.map(n => [n.id, n]));
	const keep = <T extends FlowNode>(fresh: T): T => {
		const o = old.get(fresh.id);
		return { ...o, ...fresh, position: o?.dragging ? o.position : fresh.position, selected: select ? select.has(fresh.id) : o?.selected ?? false } as T;
	};
	// 큰 틀이 먼저(아래), 안에 든 작은 틀이 위로
	const groups = [...d.groups].sort((a, b) => b.w * b.h - a.w * a.h).map(group => keep<GroupNode>({
		id: group.id, type: 'group-frame', position: { x: group.x, y: group.y }, width: group.w, height: group.h, data: { group },
		dragHandle: '.group-handle', zIndex: -1, style: { pointerEvents: 'none' },
	}));
	// 도형은 그림이라 테이블·메모 아래
	return [...groups,
		...d.shapes.map(shape => keep<ShapeNode>({ id: shape.id, type: 'shape', position: { x: shape.x, y: shape.y }, width: shape.w, height: shape.h, data: { shape } })),
		...d.tables.map(table => keep<TableNode>({ id: table.id, type: 'table', position: { x: table.x, y: table.y }, data: { table } })),
		...d.memos.map(memo => keep<MemoNode>({ id: memo.id, type: 'memo', position: { x: memo.x, y: memo.y }, width: memo.w, height: memo.h, data: { memo } }))];
}

const MARKER = { type: MarkerType.ArrowClosed, width: 18, height: 18 };

export function toEdges(d: UsedTables, current: LinkEdge[], select?: ReadonlySet<string>): LinkEdge[] {
	const old = new Map(current.map(e => [e.id, e]));
	return d.links.map(link => {
		const id = linkId(link), o = old.get(id);
		return { ...o, id, type: 'link', source: link.from, target: link.to, data: { link }, selected: select ? select.has(id) : o?.selected ?? false,
			markerEnd: link.arrow === 'end' || link.arrow === 'both' ? MARKER : undefined, markerStart: link.arrow === 'start' || link.arrow === 'both' ? MARKER : undefined };
	});
}
