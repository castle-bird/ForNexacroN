// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesDiagram.tsx).
// ERD 그림(React Flow): 테이블(머리 + 컬럼 줄)·메모·그룹 틀·도형을 그림 안에서 바로 만들고 고친다
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Background, BackgroundVariant, ConnectionLineType, ConnectionMode, Controls, MiniMap, Panel, ReactFlow, ReactFlowProvider, useReactFlow, type Connection, type XYPosition } from '@xyflow/react';
import { clsx } from 'clsx';
import type { UsedTables } from '../../core/tables';
import { GRID } from './diagramGeometry';
import type { Edit } from './usedTablesData';
import { useDiagramEdit, type Tool } from './usedTablesEdit';
import { DiagramContext } from './usedTablesField';
import { saveDiagramImage } from './usedTablesImage';
import { useDiagramKeys } from './usedTablesKeys';
import { EDGE_TYPES, Guides, ZoomLevel } from './usedTablesLinks';
import { DiagramMenu, edgeMenu, nodeMenu, paneMenu, selectionMenu, type MenuEntry, type MenuState } from './usedTablesMenu';
import { fieldKey, type FlowNode, type LinkEdge } from './usedTablesModel';
import { NODE_TYPES } from './usedTablesNodes';
import { FIT, useDiagramDrag, useDiagramState, useShown, type FocusRequest } from './usedTablesState';
import { HelpPanel, Toolbar } from './usedTablesToolbar';

interface DiagramProps {
	data: UsedTables;
	onChange: Edit;
	onUndo(): void;
	onRedo(): void;
	canUndo: boolean;
	canRedo: boolean;
	focus?: FocusRequest;
}

const isLight = () => document.body.matches('.vscode-light, .vscode-high-contrast-light');

export function UsedTablesDiagram(props: DiagramProps) {
	return <ReactFlowProvider><Diagram {...props} /></ReactFlowProvider>;
}

/** 도움말은 바깥을 누르면 닫힌다 */
function useHelp() {
	const [help, setHelp] = useState(false);
	useEffect(() => {
		if (!help) { return; }
		const close = (e: PointerEvent) => {
			if (!(e.target as Element).closest('.flow-help, .flow-toolbar button[aria-label="도움말"]')) { setHelp(false); }
		};
		document.addEventListener('pointerdown', close, true);
		return () => document.removeEventListener('pointerdown', close, true);
	}, [help]);
	return [help, setHelp] as const;
}

function Diagram({ data, onChange, onUndo, onRedo, canUndo, canRedo, focus }: DiagramProps) {
	const flow = useReactFlow<FlowNode, LinkEdge>();
	const wrapper = useRef<HTMLDivElement>(null);
	const { nodes, edges, setNodes, setEdges, latest, selectNext } = useDiagramState(data, focus);
	const { guides, handlers } = useDiagramDrag({ latest, setNodes, setEdges, onChange });
	const { shownNodes, shownEdges } = useShown(nodes, edges);
	const [editing, setEditing] = useState<string>();
	const [menu, setMenu] = useState<MenuState>();
	const [help, setHelp] = useHelp();
	/** 그림만 편집기 전체로 */
	const [full, setFull] = useState(false);
	const [placing, setPlacing] = useState<Tool>();
	/** 그림 위 마우스 자리(화면 좌표). 밖으로 나가면 없음 */
	const pointer = useRef<XYPosition>(undefined);
	const actions = useDiagramEdit({ data, onChange, latest, wrapper, selectNext, setNodes, setEdges, setEditing });
	const target = { edit: onChange, actions, setEditing };
	const pick = (tool: Tool) => setPlacing(current => current === tool ? undefined : tool);

	useDiagramKeys({
		wrapper, actions, undo: onUndo, redo: onRedo, pick,
		cancel: () => {
			if (!placing && !help && !full) { return false; }
			if (placing) { setPlacing(undefined); } else if (help) { setHelp(false); } else { setFull(false); }
			return true;
		},
		pasteAt: () => pointer.current && flow.screenToFlowPosition(pointer.current),
	});

	const saveImage = async () => {
		const view = wrapper.current?.querySelector<HTMLElement>('.react-flow__viewport');
		if (!view || !latest.current.nodes.length) { return; }
		actions.select(() => false);
		setEditing(undefined);
		setPlacing(undefined);
		// 고른 표시가 풀린 화면을 찍게 두 프레임 기다림
		await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		await saveDiagramImage(view, latest.current.nodes);
	};

	// 안 바뀌게(노드들이 받는 context가 끄는 프레임마다 바뀌어 모든 노드를 다시 그리지 않게)
	const openMenu = useCallback((e: ReactMouseEvent | MouseEvent, items: MenuEntry[]) => {
		e.preventDefault();
		setMenu({ x: e.clientX, y: e.clientY, items });
	}, []);
	const context = useMemo(() => ({ editing, setEditing, edit: onChange, openMenu }), [editing, onChange, openMenu]);
	const at = (e: ReactMouseEvent | MouseEvent) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
	/** 우클릭한 것이 안 골라져 있으면 그것만 고른다 */
	const selectClicked = (item: { id: string; selected?: boolean }) => { if (!item.selected) { actions.select(id => id === item.id); } };
	const fit = () => void flow.fitView({ ...FIT, duration: 200 });

	const onPaneMenu = (e: ReactMouseEvent | MouseEvent) => openMenu(e, paneMenu(target, at(e), { empty: !nodes.length, fit, save: () => void saveImage() }));
	const onNodeMenu = (e: ReactMouseEvent, node: FlowNode) => {
		selectClicked(node);
		const picked = nodes.filter(n => n.selected);
		openMenu(e, node.selected && picked.length > 1 ? selectionMenu(target, picked) : nodeMenu(target, node, nodes));
	};
	const onEdgeMenu = (e: ReactMouseEvent, edge: LinkEdge) => {
		selectClicked(edge);
		openMenu(e, edgeMenu(target, edge));
	};
	const onConnect = ({ source, target: end }: Connection) => {
		// 같은 두 끝은 한 번만(방향을 바꾸려면 선 우클릭)
		if (source !== end && !data.links.some(l => (l.from === source && l.to === end) || (l.from === end && l.to === source))) {
			onChange(d => ({ ...d, links: [...d.links, { from: source, to: end, arrow: 'end', label: '' }] }));
		}
	};
	const fullLabel = full ? '원래 크기로' : '전체 화면';

	return <DiagramContext value={context}>
		<div ref={wrapper} className={clsx('used-tables-flow', { full, placing })}
			onPointerMove={e => { pointer.current = { x: e.clientX, y: e.clientY }; }} onPointerLeave={() => { pointer.current = undefined; }}>
			<ReactFlow nodes={shownNodes} edges={shownEdges} nodeTypes={NODE_TYPES} edgeTypes={EDGE_TYPES} {...handlers} onConnect={onConnect}
				onPaneContextMenu={onPaneMenu} onNodeContextMenu={onNodeMenu} onSelectionContextMenu={(e, picked) => openMenu(e, selectionMenu(target, picked))} onEdgeContextMenu={onEdgeMenu}
				onEdgeDoubleClick={(_, edge) => setEditing(fieldKey(edge.id, 'label'))}
				onPaneClick={e => {
					if (placing) {
						actions.place(placing, at(e));
						setPlacing(undefined);
					}
				}}
				onDoubleClick={e => { if ((e.target as Element).classList.contains('react-flow__pane')) { actions.addTable(at(e)); } }}
				connectionMode={ConnectionMode.Loose} connectionLineType={ConnectionLineType.SmoothStep} defaultMarkerColor="var(--vscode-descriptionForeground)"
				snapToGrid snapGrid={[GRID, GRID]} panOnScroll selectionOnDrag panOnDrag={[1]} deleteKeyCode={null} zoomOnDoubleClick={false} elevateNodesOnSelect={false}
				colorMode={isLight() ? 'light' : 'dark'} fitView fitViewOptions={FIT} proOptions={{ hideAttribution: true }} minZoom={0.2} maxZoom={2}>
				<Background variant={BackgroundVariant.Dots} gap={GRID} size={1.2} />
				<MiniMap pannable zoomable nodeBorderRadius={6} nodeStrokeWidth={2} nodeClassName={n => n.type ?? ''} />
				<Controls showInteractive={false} fitViewOptions={{ ...FIT, duration: 200 }}><ZoomLevel /></Controls>
				<Toolbar placing={placing} onPick={pick} undo={canUndo ? onUndo : undefined} redo={canRedo ? onRedo : undefined} help={help} onHelp={() => setHelp(on => !on)} />
				<Panel position="top-right" className="flow-corner">
					<button type="button" className="flow-export codicon codicon-file-media" title="이미지로 저장 (PNG)" aria-label="이미지로 저장" disabled={!nodes.length} onClick={() => void saveImage()} />
					<button type="button" className={`flow-full codicon codicon-${full ? 'screen-normal' : 'screen-full'}`} title={full ? `${fullLabel} (Esc)` : fullLabel}
						aria-label={fullLabel} aria-pressed={full} onClick={() => setFull(on => !on)} />
				</Panel>
				{help && <HelpPanel />}
				{guides && <Guides x={guides.x} y={guides.y} />}
				{!nodes.length && <Panel position="top-center" className="flow-empty">
					<p>빈 곳을 더블클릭하거나 우클릭해 테이블·메모·그룹을 추가해 주세요.</p>
					<button type="button" className="btn btn-primary" onClick={() => actions.addTable()}>테이블 추가</button>
				</Panel>}
			</ReactFlow>
			{menu && <DiagramMenu {...menu} onClose={() => setMenu(undefined)} />}
		</div>
	</DiagramContext>;
}
