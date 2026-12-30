// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesDiagram.tsx).
// 그림에 박스를 더하고, 옮기고, 복사하고, 지우는 명령. 도구 줄·단축키·우클릭 메뉴가 같이 쓴다
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useReactFlow, type XYPosition } from '@xyflow/react';
import { snap } from '../../core/erdLayout';
import { defaultShapeColor, FLOW_SHAPE_SIZE, GROUP_SIZE, isCardShape, MEMO_SIZE, SHAPE_SIZE, type ShapeKind, type TableColor, type UsedTables } from '../../core/tables';
import { GRID, inside, sizeOf } from './diagramGeometry';
import type { Edit } from './usedTablesData';
import { fieldKey, linkId, mapItems, newId, paintItems, removeItems, type FlowNode, type LinkEdge } from './usedTablesModel';

/** 도구 줄 도구. 고른 뒤 그림을 클릭하면 그 자리에 놓는다 */
export type Tool = 'table' | 'memo' | 'group' | ShapeKind;
type Clip = UsedTables & { box: { x: number; y: number; w: number; h: number } };

const TABLE_SIZE = { w: 200, h: 80 };
const shapeSize = (kind: ShapeKind) => isCardShape(kind) ? FLOW_SHAPE_SIZE : SHAPE_SIZE;
/** 붙여넣기 때 원래 자리에서 비키는 거리 */
const PASTE_OFFSET = GRID * 2;

/** 이 웹뷰 안의 클립보드 */
let clipboard: Clip | undefined;
let pasteCount = 0;

export function useDiagramEdit({ data, onChange, latest, wrapper, selectNext, setNodes, setEdges, setEditing }: {
	data: UsedTables;
	onChange: Edit;
	latest: RefObject<{ nodes: FlowNode[]; edges: LinkEdge[] }>;
	wrapper: RefObject<HTMLDivElement | null>;
	/** 다음 data 반영 때 고를 것(추가·붙여넣기·복제한 것) */
	selectNext: RefObject<ReadonlySet<string> | undefined>;
	setNodes: Dispatch<SetStateAction<FlowNode[]>>;
	setEdges: Dispatch<SetStateAction<LinkEdge[]>>;
	setEditing: Dispatch<SetStateAction<string | undefined>>;
}) {
	const flow = useReactFlow();
	const select = (picked: (id: string) => boolean) => {
		setNodes(ns => ns.map(n => ({ ...n, selected: picked(n.id) })));
		setEdges(es => es.map(e => ({ ...e, selected: picked(e.id) })));
	};
	const selectedIds = () => new Set([...latest.current.nodes, ...latest.current.edges].filter(item => item.selected).map(item => item.id));

	/** 놓을 자리: at, 없으면 w×h 박스가 그림 가운데 오게. 같은 자리에 이미 있으면 비켜서(대각선으로) */
	const freeSpot = (at: XYPosition | undefined, { w, h }: { w: number; h: number }) => {
		const r = wrapper.current!.getBoundingClientRect();
		const center = flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
		let x = snap(at?.x ?? center.x - w / 2), y = snap(at?.y ?? center.y - h / 2);
		while (latest.current.nodes.some(n => n.type !== 'group-frame' && Math.abs(n.position.x - x) < GRID && Math.abs(n.position.y - y) < GRID)) {
			x += GRID * 2;
			y += GRID * 2;
		}
		return { x, y };
	};
	/** 새 것 추가: 고르고, field가 있으면 바로 그 칸 입력 */
	const addItem = (id: string, field: string | undefined, add: (d: UsedTables) => UsedTables) => {
		selectNext.current = new Set([id]);
		onChange(add);
		if (field) { setEditing(fieldKey(id, field)); }
	};
	const addTable = (at?: XYPosition) => {
		const id = newId(), spot = freeSpot(at, TABLE_SIZE);
		addItem(id, 'name', d => ({ ...d, tables: [...d.tables, { id, name: '', desc: '', crud: [], columns: [], keysOnly: false, color: '', ...spot }] }));
	};
	const addMemo = (at?: XYPosition) => {
		const id = newId(), spot = freeSpot(at, MEMO_SIZE);
		addItem(id, 'text', d => ({ ...d, memos: [...d.memos, { id, text: '', color: 'yellow', ...spot, ...MEMO_SIZE }] }));
	};
	const addShape = (kind: ShapeKind, at?: XYPosition) => {
		const id = newId(), size = shapeSize(kind), spot = freeSpot(at, size);
		addItem(id, isCardShape(kind) ? 'text' : undefined, d => ({ ...d, shapes: [...d.shapes, { id, kind, text: '', color: defaultShapeColor(kind), ...spot, ...size }] }));
	};
	/** 그룹: around가 있으면 그것을 감싸는 크기로, 없으면 기본 크기 */
	const addGroup = (at?: XYPosition, around: FlowNode[] = []) => {
		const id = newId();
		let box = { ...GROUP_SIZE, ...freeSpot(at, GROUP_SIZE) };
		if (around.length) {
			const x0 = Math.min(...around.map(n => n.position.x)), y0 = Math.min(...around.map(n => n.position.y));
			const x1 = Math.max(...around.map(n => n.position.x + sizeOf(n).w)), y1 = Math.max(...around.map(n => n.position.y + sizeOf(n).h));
			box = { x: snap(x0 - GRID * 2), y: snap(y0 - GRID * 4), w: snap(x1 - x0 + GRID * 4), h: snap(y1 - y0 + GRID * 6) };
		}
		addItem(id, 'title', d => ({ ...d, groups: [...d.groups, { id, title: '', color: 'blue', ...box }] }));
	};
	/** 고른 도구를 at(그림 좌표)이 가운데 오게 놓는다 */
	const place = (tool: Tool, at: XYPosition) => {
		const { w, h } = tool === 'table' ? TABLE_SIZE : tool === 'memo' ? MEMO_SIZE : tool === 'group' ? GROUP_SIZE : shapeSize(tool);
		const p = { x: at.x - w / 2, y: at.y - h / 2 };
		if (tool === 'table') { addTable(p); } else if (tool === 'memo') { addMemo(p); } else if (tool === 'group') { addGroup(p); } else { addShape(tool, p); }
	};

	/** 방향키: 고른 것을 옮긴다(그룹 틀이면 안에 든 것도 같이) */
	const nudge = (dx: number, dy: number) => {
		const { nodes } = latest.current, picked = nodes.filter(n => n.selected);
		if (!picked.length) { return false; }
		const frames = picked.filter(n => n.type === 'group-frame');
		const ids = new Set(nodes.filter(n => n.selected || frames.some(f => inside(f, n))).map(n => n.id));
		onChange(d => mapItems(d, item => ids.has(item.id) ? { ...item, x: item.x + dx, y: item.y + dy } : item));
		return true;
	};
	const remove = (ids: ReadonlySet<string>) => { if (ids.size) { onChange(d => removeItems(d, ids)); } };

	/** ids의 박스와 그 사이 선, 묶음 전체 범위(붙일 때 마우스 자리를 가운데로) */
	const clipOf = (ids: ReadonlySet<string>): Clip | undefined => {
		const picked = <T extends { id: string }>(items: T[]) => items.filter(item => ids.has(item.id));
		const tables = picked(data.tables), memos = picked(data.memos), groups = picked(data.groups), shapes = picked(data.shapes);
		const ends = new Set([...tables, ...memos, ...shapes].map(n => n.id));
		// 테이블 크기는 그려진 것에서(데이터에 없음)
		const boxes = latest.current.nodes.filter(n => ids.has(n.id)).map(n => ({ x: n.position.x, y: n.position.y, ...sizeOf(n) }));
		if (!boxes.length) { return undefined; }
		const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
		const box = { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y };
		return { tables, memos, groups, shapes, links: data.links.filter(l => ends.has(l.from) && ends.has(l.to)), box };
	};
	/** 새 id로 dx·dy만큼 비켜 넣는다 */
	const insert = (clip: Clip, dx: number, dy: number) => {
		const ids = new Map<string, string>();
		const fresh = <T extends { id: string; x: number; y: number }>(items: T[]) => items.map(item => {
			const id = newId();
			ids.set(item.id, id);
			return { ...item, id, x: item.x + dx, y: item.y + dy };
		});
		const tables = fresh(clip.tables).map(t => ({ ...t, columns: t.columns.map(c => ({ ...c, id: newId() })) }));
		const memos = fresh(clip.memos), groups = fresh(clip.groups), shapes = fresh(clip.shapes);
		const links = clip.links.map(l => ({ ...l, from: ids.get(l.from)!, to: ids.get(l.to)! }));
		selectNext.current = new Set([...ids.values(), ...links.map(linkId)]);
		onChange(d => ({ tables: [...d.tables, ...tables], memos: [...d.memos, ...memos], groups: [...d.groups, ...groups], shapes: [...d.shapes, ...shapes], links: [...d.links, ...links] }));
	};
	const copy = (ids: ReadonlySet<string> = selectedIds()) => {
		const clip = clipOf(ids);
		if (!clip) { return false; }
		clipboard = clip;
		pasteCount = 0;
		return true;
	};
	/** 붙여넣기: at(그림 좌표)이 있으면 묶음 가운데를 거기에, 없으면 원래 자리에서 조금씩 비켜서 */
	const paste = (at?: XYPosition) => {
		if (!clipboard) { return; }
		const { x, y, w, h } = clipboard.box;
		pasteCount++;
		insert(clipboard, at ? snap(at.x - w / 2 - x) : PASTE_OFFSET * pasteCount, at ? snap(at.y - h / 2 - y) : PASTE_OFFSET * pasteCount);
	};
	return {
		select, selectedIds, addTable, addMemo, addShape, addGroup, place, nudge, remove, copy, paste,
		canPaste: () => Boolean(clipboard),
		/** 복제: 붙여넣기와 같되 클립보드는 그대로 */
		duplicate: (ids: ReadonlySet<string> = selectedIds()) => {
			const clip = clipOf(ids);
			if (clip) { insert(clip, PASTE_OFFSET, PASTE_OFFSET); }
		},
		paint: (ids: ReadonlySet<string>, color: TableColor) => onChange(d => paintItems(d, ids, color)),
		/** F2·Enter: 고른 것 하나의 이름(메모·도형은 내용) 편집 */
		editSelected: () => {
			const [node, ...rest] = latest.current.nodes.filter(n => n.selected);
			if (!node || rest.length) { return false; }
			setEditing(fieldKey(node.id, node.type === 'table' ? 'name' : node.type === 'group-frame' ? 'title' : 'text'));
			return true;
		},
	};
}
export type DiagramEdit = ReturnType<typeof useDiagramEdit>;
