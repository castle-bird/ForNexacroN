// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesDiagram.tsx).
// ERD 우클릭 메뉴: 빈 곳, 박스, 여러 개, 선
import type { Dispatch, SetStateAction } from 'react';
import type { XYPosition } from '@xyflow/react';
import { ARROWS, NOTE_COLORS, SHAPES, type Arrow, type NoteColor, type TableColor } from '../../core/tables';
import { post } from '../host';
import { inside } from './diagramGeometry';
import { Menu } from './menu';
import type { Edit } from './usedTablesData';
import type { DiagramEdit } from './usedTablesEdit';
import { editItem, editLink, editTable, fieldKey, insertColumn, mixedKeys, type FlowNode, type LinkEdge } from './usedTablesModel';

export type MenuEntry = { label: string; run(): void; kbd?: string; checked?: boolean; disabled?: boolean; swatch?: NoteColor } | 'separator';
export interface MenuState { x: number; y: number; items: MenuEntry[] }
interface MenuTarget { edit: Edit; actions: DiagramEdit; setEditing: Dispatch<SetStateAction<string | undefined>> }

const ARROW_LABELS: Record<Arrow, string> = { none: '화살표 없음', end: '끝에 화살표', start: '시작에 화살표', both: '양쪽 화살표' };

const colorItems = (current: TableColor | undefined, apply: (color: NoteColor) => void): MenuEntry[] =>
	NOTE_COLORS.map(([color, label]) => ({ label, swatch: color, ...current !== undefined && { checked: current === color }, run: () => apply(color) }));

const clipItems = ({ actions }: MenuTarget, ids: ReadonlySet<string>): MenuEntry[] => [
	{ label: '복사', kbd: 'Ctrl+C', run: () => actions.copy(ids) },
	{ label: '복제', kbd: 'Ctrl+D', run: () => actions.duplicate(ids) },
	{ label: '삭제', kbd: 'Delete', run: () => actions.remove(ids) },
];

export function paneMenu({ actions }: MenuTarget, at: XYPosition, view: { empty: boolean; fit(): void; save(): void }): MenuEntry[] {
	return [
		{ label: '테이블 추가', run: () => actions.addTable(at) },
		{ label: '메모 추가', run: () => actions.addMemo(at) },
		{ label: '그룹 추가', run: () => actions.addGroup(at) },
		...SHAPES.map(([kind, label]) => ({ label: `${label} 추가`, run: () => actions.addShape(kind, at) })),
		'separator',
		{ label: '붙여넣기', kbd: 'Ctrl+V', run: () => actions.paste(at), disabled: !actions.canPaste() },
		{ label: '모두 선택', kbd: 'Ctrl+A', run: () => actions.select(() => true), disabled: view.empty },
		{ label: '전체 보기', run: view.fit, disabled: view.empty },
		{ label: '이미지로 저장 (PNG)…', run: view.save, disabled: view.empty },
	];
}

export function nodeMenu(target: MenuTarget, node: FlowNode, nodes: FlowNode[]): MenuEntry[] {
	const { edit, actions, setEditing } = target, { id } = node, ids = new Set([id]);
	const rename = (label: string, field: string): MenuEntry => ({ label, kbd: 'F2', run: () => setEditing(fieldKey(id, field)) });
	const colors = (color: TableColor) => colorItems(color, next => actions.paint(ids, next));
	switch (node.type) {
		case 'table': {
			const t = node.data.table;
			return [
				{ label: '컬럼 추가', run: () => setEditing(insertColumn(edit, id)) },
				rename('이름 편집', 'name'),
				{ label: '설명 편집', run: () => setEditing(fieldKey(id, 'desc')) },
				...mixedKeys(t) ? [{ label: t.keysOnly ? '모든 컬럼 보기' : 'PK만 보기', run: () => editTable(edit, id, x => ({ ...x, keysOnly: !x.keysOnly })) }] : [],
				'separator',
				{ label: '이 테이블을 감싸는 그룹', run: () => actions.addGroup(undefined, [node]) },
				'separator',
				{ label: '기본 색', checked: !t.color, run: () => actions.paint(ids, '') },
				...colors(t.color),
				'separator',
				...clipItems(target, ids),
			];
		}
		case 'shape': {
			const s = node.data.shape, url = s.kind === 'controller' ? s.text.split('\n')[0]?.trim() : '';
			return [
				...url ? [{ label: 'Controller로 이동', run: () => post({ type: 'openTransaction', url }) }, 'separator' as const] : [],
				rename(s.text ? '글자 편집' : '글자 넣기', 'text'),
				'separator',
				...SHAPES.map(([kind, label]) => ({ label, checked: s.kind === kind, run: () => editItem(edit, 'shapes', id, x => ({ ...x, kind })) })),
				'separator',
				...colors(s.color),
				'separator',
				...clipItems(target, ids),
			];
		}
		case 'memo':
			return [rename('내용 편집', 'text'), 'separator', ...colors(node.data.memo.color), 'separator', ...clipItems(target, ids)];
		case 'group-frame': {
			const all = new Set([id, ...nodes.filter(n => n.id !== id && inside(node, n)).map(n => n.id)]);
			return [
				rename('이름 편집', 'title'),
				{ label: `안에 든 것까지 선택 (${all.size - 1})`, disabled: all.size === 1, run: () => actions.select(key => all.has(key)) },
				'separator',
				...colors(node.data.group.color),
				'separator',
				{ label: '그룹만 삭제 (안의 것은 그대로)', kbd: 'Delete', run: () => actions.remove(ids) },
				{ label: '그룹과 안의 것 모두 삭제', run: () => actions.remove(all) },
			];
		}
	}
}

export function selectionMenu(target: MenuTarget, picked: FlowNode[]): MenuEntry[] {
	const ids = new Set(picked.map(n => n.id)), { actions } = target;
	return [
		{ label: `그룹으로 묶기 (${picked.length})`, run: () => actions.addGroup(undefined, picked) },
		'separator',
		...colorItems(undefined, color => actions.paint(ids, color)),
		...picked.some(n => n.type === 'table') ? [{ label: '테이블 기본 색', run: () => actions.paint(ids, '') }] : [],
		'separator',
		...clipItems(target, ids),
	];
}

export function edgeMenu({ edit, actions, setEditing }: MenuTarget, { id, data }: LinkEdge): MenuEntry[] {
	const { from, to, arrow, label } = data!.link;
	return [
		...ARROWS.map(next => ({ label: ARROW_LABELS[next], checked: arrow === next, run: () => editLink(edit, id, { arrow: next }) })),
		{ label: '방향 바꾸기', disabled: arrow === 'none' || arrow === 'both', run: () => editLink(edit, id, { from: to, to: from }) },
		'separator',
		{ label: label ? '글자 편집' : '글자 넣기', run: () => setEditing(fieldKey(id, 'label')) },
		{ label: '선 삭제', kbd: 'Delete', run: () => actions.remove(new Set([id])) },
	];
}

export function DiagramMenu({ x, y, items, onClose }: MenuState & { onClose(): void }) {
	return <Menu key={`${x},${y}`} x={x} y={y} onClose={onClose}>
		{items.map((item, i) => item === 'separator' ? <div key={i} className="menu-separator" role="separator" />
			: <button key={i} type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked} disabled={item.disabled}
				onClick={() => { onClose(); item.run(); }}>
				<span className="menu-label">
					{item.checked !== undefined && <span className={`codicon codicon-${item.checked ? 'check' : 'blank'}`} aria-hidden="true" />}
					{item.swatch && <span className={`swatch note-${item.swatch}`} />}{item.label}
				</span>
				{item.kbd && <kbd>{item.kbd}</kbd>}
			</button>)}
	</Menu>;
}
