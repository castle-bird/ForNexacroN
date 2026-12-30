// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesNodes.tsx).
// ERD 도형: 네모·동그라미 같은 그림과 Nexacro 데이터 흐름 카드(Dataset·Controller 등)
import { useEffect, type ReactNode } from 'react';
import { Handle, NodeResizer, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { clsx } from 'clsx';
import { isCardShape, SHAPES, type CardShapeKind, type ShapeKind } from '../../core/tables';
import { MemoInput, useDiagram } from './usedTablesField';
import { editItem, fieldKey, type ShapeNode } from './usedTablesModel';

/** 박스 네 면의 연결점 */
export const SIDES = [['t', Position.Top], ['r', Position.Right], ['b', Position.Bottom], ['l', Position.Left]] as const;
/** NodeResizer가 끝낸 크기·자리 → 저장값 */
export const boxOf = (p: { x: number; y: number; width: number; height: number }) => ({ x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.width), h: Math.round(p.height) });

type PlainShapeKind = Exclude<ShapeKind, CardShapeKind>;
const RECT = <rect x="0" y="0" width="100" height="100" rx="2" />;
/** 도형 SVG(100×100 칸을 박스 크기로 늘림, 선 굵기는 그대로). 도구 줄 아이콘도 이것 */
const SHAPE_SVG: Record<PlainShapeKind, ReactNode> = {
	rect: RECT,
	ellipse: <ellipse cx="50" cy="50" rx="50" ry="50" />,
	triangle: <polygon points="50,0 100,100 0,100" />,
	diamond: <polygon points="50,0 100,50 50,100 0,50" />,
	trapezoid: <polygon points="20,0 80,0 100,100 0,100" />,
};
/** 연결점: 도형 둘레의 위·오른쪽·아래·왼쪽 점(박스 비율, 선이 도형에 붙게). 기울어진 변은 그 변 가운데 */
const BOX_POINTS = [[.5, 0], [1, .5], [.5, 1], [0, .5]];
const SLANTED_POINTS: Partial<Record<ShapeKind, number[][]>> = {
	triangle: [[.5, 0], [.75, .5], [.5, 1], [.25, .5]],
	trapezoid: [[.5, 0], [.9, .5], [.5, 1], [.1, .5]],
};
const CARDS: Record<CardShapeKind, { icon: string; placeholder: string }> = {
	dataset: { icon: 'symbol-array', placeholder: 'Dataset ID' },
	dataObject: { icon: 'json', placeholder: 'DataObject ID' },
	transaction: { icon: 'arrow-swap', placeholder: 'svcId' },
	controller: { icon: 'globe', placeholder: '/api/path' },
	service: { icon: 'gear', placeholder: 'Service.method' },
	mapper: { icon: 'file-code', placeholder: 'Mapper.sqlId' },
	repository: { icon: 'database', placeholder: 'Repository.method' },
};
const labelOf = (kind: ShapeKind) => SHAPES.find(([k]) => k === kind)![1];

export const shapeIcon = (kind: ShapeKind): ReactNode => isCardShape(kind)
	? <span className={`codicon codicon-${CARDS[kind].icon}`} aria-hidden="true" />
	: <svg className="shape-icon" viewBox="-6 -6 112 112" aria-hidden="true">{SHAPE_SVG[kind]}</svg>;

/** 글자의 인라인 마크다운(**굵게**, `코드`) */
const renderText = (text: string): ReactNode => text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
	part.length > 4 && part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong>
		: part.length > 2 && part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : part);

function Badge({ kind, icon, children }: { kind: string; icon: string; children: ReactNode }) {
	return <span className={`shape-badge badge-${kind}`}><span className={`codicon codicon-${icon}`} aria-hidden="true" /><span>{children}</span></span>;
}

/** 첫 줄이 [배지]인 글자. 데이터 흐름의 '[미등록 Dataset]'처럼 카드가 아닌 도형에 쓴다 */
function renderPlain(text: string): ReactNode {
	const [, tag, body] = /^\s*\[([^\]\n]+)\][^\S\n]*\n([\s\S]*)$/.exec(text) ?? [];
	return tag ? <>
		<Badge kind={tag.startsWith('미등록') ? 'warn' : 'default'} icon={tag.startsWith('미등록') ? 'warning' : 'symbol-namespace'}>{tag}</Badge>
		<span className="shape-body">{renderText(body)}</span>
	</> : <span>{renderText(text)}</span>;
}

/** 도형: 끝 손잡이로 크기, 더블클릭으로 가운데 글자. 연결점은 도형 둘레 위 */
export function ShapeBox({ id, data, selected }: NodeProps<ShapeNode>) {
	const { edit, editing, setEditing } = useDiagram();
	const s = data.shape, k = fieldKey(id, 'text'), kind = s.kind;
	// 모양이 바뀌면 연결점 자리가 바뀌니 React Flow가 다시 재야 선이 따라온다(크기는 % 자리라 그대로)
	const updateInternals = useUpdateNodeInternals();
	// eslint-disable-next-line react-hooks/exhaustive-deps -- 모양이 바뀔 때만(id는 노드마다 고정)
	useEffect(() => updateInternals(id), [kind]);
	const input = editing === k && <MemoInput k={k} value={s.text} label="도형 글자" onCommit={text => editItem(edit, 'shapes', id, x => ({ ...x, text }))} />;
	return <>
		<NodeResizer isVisible={selected} minWidth={8} minHeight={8} onResizeEnd={(_, p) => editItem(edit, 'shapes', id, x => ({ ...x, ...boxOf(p) }))} />
		<div className={clsx('used-shape', `note-${s.color}`, { selected, dim: data.dim })} data-shape={kind} onDoubleClick={() => setEditing(k)}>
			<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label={labelOf(kind)}>{isCardShape(kind) ? RECT : SHAPE_SVG[kind]}</svg>
			{isCardShape(kind) ? <div className="shape-text">
				<Badge kind={kind} icon={CARDS[kind].icon}>{labelOf(kind)}</Badge>
				{input || <span className={clsx('shape-body', !s.text && 'placeholder')}>{s.text ? renderText(s.text) : CARDS[kind].placeholder}</span>}
			</div> : (input || s.text) && <div className="shape-text">{input || renderPlain(s.text)}</div>}
		</div>
		{/* 연결점은 도형 그림 위에(뒤에 그려야 안 가려진다) */}
		{SIDES.map(([side, position], i) => {
			const [x, y] = (SLANTED_POINTS[kind] ?? BOX_POINTS)[i];
			return <Handle key={side} type="source" position={position} id={side}
				style={{ left: `${x * 100}%`, top: `${y * 100}%`, right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)' }} />;
		})}
	</>;
}
