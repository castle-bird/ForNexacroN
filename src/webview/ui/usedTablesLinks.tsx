// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesDiagram.tsx).
// ERD 박스를 잇는 선, 끌 때의 정렬 안내선, 지금 배율
import { BaseEdge, ControlButton, EdgeLabelRenderer, getSmoothStepPath, Position, useInternalNode, useReactFlow, useStore, ViewportPortal, type EdgeProps } from '@xyflow/react';
import { straightAt } from './diagramGeometry';
import { Field, useDiagram } from './usedTablesField';
import { editLink, fieldKey, type LinkEdge } from './usedTablesModel';

/** 선: 두 박스가 겹쳐 마주 보면 곧은 선, 아니면 둥글게 꺾인 직각선 + 화살표(선택) + 가운데 글자(더블클릭으로 편집) */
function LinkLine({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerStart, markerEnd, data, style }: EdgeProps<LinkEdge>) {
	const { editing, edit } = useDiagram();
	const vertical = sourcePosition === Position.Top || sourcePosition === Position.Bottom;
	// 도형은 연결점(둘레 위 점)에서 바로 나가게: 곧은 선은 박스 범위로 자리를 정해 도형 밖에서 시작할 수 있다
	const a = useInternalNode(source), b = useInternalNode(target);
	const at = a?.type === 'shape' || b?.type === 'shape' ? undefined : straightAt(a, b, vertical);
	const [path, x, y] = at === undefined ? getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 12 })
		: vertical ? [`M ${at},${sourceY} L ${at},${targetY}`, at, (sourceY + targetY) / 2] : [`M ${sourceX},${at} L ${targetX},${at}`, (sourceX + targetX) / 2, at];
	const { label } = data!.link, k = fieldKey(id, 'label');
	return <>
		<BaseEdge id={id} path={path} markerStart={markerStart} markerEnd={markerEnd} style={style} interactionWidth={16} />
		{(label || editing === k) && <EdgeLabelRenderer>
			<div className="link-label nopan" style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}>
				<Field k={k} value={label} placeholder="관계" onCommit={next => editLink(edit, id, { label: next })} label="선 글자" />
			</div>
		</EdgeLabelRenderer>}
	</>;
}
export const EDGE_TYPES = { link: LinkLine };

/** 정렬 안내선(그림 좌표에 그려 확대·이동을 따라감, 굵기는 화면 1px) */
export function Guides({ x, y }: { x?: number; y?: number }) {
	const zoom = useStore(s => s.transform[2]), far = 100000;
	return <ViewportPortal>
		{x !== undefined && <div className="align-guide" style={{ left: x, top: -far, width: 0, height: far * 2, borderLeftWidth: 1 / zoom }} />}
		{y !== undefined && <div className="align-guide" style={{ left: -far, top: y, width: far * 2, height: 0, borderTopWidth: 1 / zoom }} />}
	</ViewportPortal>;
}

/** 왼쪽 아래 확대·축소 버튼 밑 지금 배율(%). 누르면 100%로. 배율만 구독해 이것만 다시 그린다 */
export function ZoomLevel() {
	const zoom = useStore(s => s.transform[2]), flow = useReactFlow();
	const percent = Math.round(zoom * 100);
	return <ControlButton className="zoom-level" title="100%로" aria-label={`배율 ${percent}%, 누르면 100%로`} onClick={() => void flow.zoomTo(1, { duration: 200 })}>{percent}%</ControlButton>;
}
