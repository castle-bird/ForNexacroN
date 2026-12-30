// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesDiagram.tsx).
// 그림 상태: 내용·자리·선은 data(저장 대상)가 기준이고, 선택·잰 크기·끄는 중 자리만 React Flow 것을 둔다
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { applyEdgeChanges, applyNodeChanges, useReactFlow, type EdgeChange, type NodeChange, type XYPosition } from '@xyflow/react';
import type { UsedTables } from '../../core/tables';
import { alignTo, facingSides, inside } from './diagramGeometry';
import type { Edit } from './usedTablesData';
import { mapItems, toEdges, toNodes, type FlowNode, type LinkEdge } from './usedTablesModel';

/** 화면에 맞출 박스. key가 바뀌면 다시 맞춘다 */
export interface FocusRequest { ids: string[]; key: number }
/** 100%보다 크게 키우지 않는다 */
export const FIT = { maxZoom: 1, padding: 0.2 };

export function useDiagramState(data: UsedTables, focus: FocusRequest | undefined) {
	const flow = useReactFlow();
	// 처음 그릴 때부터 노드가 있어야 fitView가 그 노드에 맞춘다(그 뒤로는 추가해도 확대 비율 그대로)
	const [nodes, setNodes] = useState<FlowNode[]>(() => toNodes(data, []));
	const [edges, setEdges] = useState<LinkEdge[]>(() => toEdges(data, []));
	const latest = useRef({ nodes, edges });
	latest.current = { nodes, edges };
	const selectNext = useRef<ReadonlySet<string>>(undefined);
	useEffect(() => {
		const select = selectNext.current;
		selectNext.current = undefined;
		setNodes(current => toNodes(data, current, select));
		setEdges(current => toEdges(data, current, select));
	}, [data]);

	const pendingFocus = useRef<string[]>(undefined);
	useEffect(() => {
		if (focus?.ids.length) {
			pendingFocus.current = focus.ids;
			setNodes(ns => ns.map(n => ({ ...n, selected: false })));
			setEdges(es => es.map(e => ({ ...e, selected: false })));
		}
	}, [focus]);
	// 새로 추가된 노드는 React Flow가 크기를 잰(measured) 뒤에 fitView를 불러야 화면 밖으로 밀리지 않는다
	useEffect(() => {
		const ids = pendingFocus.current;
		const measured = new Set(nodes.filter(n => n.measured?.width).map(n => n.id));
		if (!ids?.every(id => measured.has(id))) { return; }
		const frame = requestAnimationFrame(() => {
			pendingFocus.current = undefined;
			void flow.fitView({ nodes: ids.map(id => ({ id })), ...FIT, duration: 200 });
		});
		return () => cancelAnimationFrame(frame);
	}, [nodes, flow]);
	return { nodes, edges, setNodes, setEdges, latest, selectNext };
}

type SetNodes = ReturnType<typeof useDiagramState>['setNodes'];
type SetEdges = ReturnType<typeof useDiagramState>['setEdges'];

/** 끌기: 다른 박스와 줄 맞춤, 그룹 틀이면 안에 든 것도 같이. 마치면 자리를 저장한다 */
export function useDiagramDrag({ latest, setNodes, setEdges, onChange }: { latest: RefObject<{ nodes: FlowNode[] }>; setNodes: SetNodes; setEdges: SetEdges; onChange: Edit }) {
	const flow = useReactFlow();
	const [guides, setGuides] = useState<{ x?: number; y?: number }>();
	/** 정렬 맞춤으로 옮긴 자리(끌기를 마칠 때 이 자리로 저장) */
	const aligned = useRef<{ id: string; position: XYPosition }>(undefined);
	/** 그룹 틀을 끄는 동안 같이 옮길 것: 시작 자리 */
	const carry = useRef<{ anchor: XYPosition; start: Map<string, XYPosition> }>(undefined);
	/** 같이 옮기는 것의 지금 자리 */
	const carried = (node: FlowNode) => {
		const { anchor, start } = carry.current ?? { anchor: node.position, start: new Map<string, XYPosition>() };
		return new Map([...start].map(([id, p]) => [id, { x: p.x + node.position.x - anchor.x, y: p.y + node.position.y - anchor.y }]));
	};

	const onNodesChange = (changes: NodeChange<FlowNode>[]) => {
		const moves = changes.filter(c => c.type === 'position');
		// 박스 하나(그룹 틀 말고)를 끄는 중이면 줄 맞춤 + 안내선. 놓을 때 온 자리도 맞춘 자리로
		const align = (change: NodeChange<FlowNode>): NodeChange<FlowNode> => {
			if (change.type !== 'position' || !change.position || moves.length > 1) { return change; }
			const node = latest.current.nodes.find(n => n.id === change.id);
			if (change.dragging && node && node.type !== 'group-frame') {
				const { position, guides: lines } = alignTo(node, change.position, latest.current.nodes, flow.getZoom());
				aligned.current = { id: change.id, position };
				setGuides(lines.x === undefined && lines.y === undefined ? undefined : lines);
				return { ...change, position };
			}
			return !change.dragging && aligned.current?.id === change.id ? { ...change, position: aligned.current.position } : change;
		};
		// 지우기는 단축키·메뉴가 data로(선까지 같이)
		const kept = changes.filter(c => c.type !== 'remove').map(align);
		if (moves.some(c => !c.dragging)) { setGuides(undefined); }
		setNodes(ns => applyNodeChanges(kept, ns));
	};
	return {
		guides,
		handlers: {
			onNodesChange,
			onEdgesChange: (changes: EdgeChange<LinkEdge>[]) => setEdges(es => applyEdgeChanges(changes.filter(c => c.type !== 'remove'), es)),
			onNodeDragStart: (_: unknown, node: FlowNode, dragged: FlowNode[]) => {
				const moving = new Set(dragged.map(n => n.id)), frames = dragged.filter(n => n.type === 'group-frame');
				const start = new Map(latest.current.nodes.filter(n => !moving.has(n.id) && frames.some(f => inside(f, n))).map(n => [n.id, n.position]));
				carry.current = { anchor: node.position, start };
			},
			onNodeDrag: (_: unknown, node: FlowNode) => {
				const positions = carried(node);
				if (positions.size) {
					setNodes(ns => ns.map(n => ({ ...n, position: positions.get(n.id) ?? n.position })));
				}
			},
			onNodeDragStop: (_: unknown, node: FlowNode, dragged: FlowNode[]) => {
				const fit = aligned.current;
				const moved = new Map([...carried(node), ...dragged.map(n => [n.id, fit?.id === n.id ? fit.position : n.position] as const)]);
				carry.current = undefined;
				aligned.current = undefined;
				setGuides(undefined);
				onChange(d => mapItems(d, item => {
					const p = moved.get(item.id);
					return p && (p.x !== item.x || p.y !== item.y) ? { ...item, x: Math.round(p.x), y: Math.round(p.y) } : item;
				}));
			},
		},
	};
}

/** 그릴 노드와 선: 테이블 하나만 고르면 그것과 이어진 것만 또렷하게(나머지는 흐리게). 선은 마주 보는 면에 */
export function useShown(nodes: FlowNode[], edges: LinkEdge[]) {
	return useMemo(() => {
		const picked = nodes.filter(n => n.selected);
		const focus = picked.length === 1 && picked[0].type === 'table' ? picked[0].id : undefined;
		const near = new Set([focus, ...edges.filter(e => e.source === focus || e.target === focus).flatMap(e => [e.source, e.target])]);
		// 고른 도형은 위로(테이블에 가려 크기 손잡이·연결점을 못 잡지 않게)
		const shownNodes = nodes.map(n => {
			const raised = n.type === 'shape' && n.selected ? { ...n, zIndex: 1 } : n;
			return focus && n.type !== 'group-frame' && !near.has(n.id) ? { ...raised, data: { ...raised.data, dim: true } } as FlowNode : raised;
		});
		const byId = new Map(nodes.map(n => [n.id, n]));
		const shownEdges = edges.map(e => {
			const a = byId.get(e.source), b = byId.get(e.target);
			const [sourceHandle, targetHandle] = a && b ? facingSides(a, b) : [undefined, undefined];
			return { ...e, sourceHandle, targetHandle, className: !focus ? undefined : e.source === focus || e.target === focus ? 'hot' : 'dim' };
		});
		return { shownNodes, shownEdges };
	}, [nodes, edges]);
}
