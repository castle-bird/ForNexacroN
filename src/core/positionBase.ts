import { coordinates, moveElement, planAttributes, referenceOf, validPosition } from './designEdit';
import type { Rect } from './layout';
import type { TextEditPlan } from './xfdl';

export type BaseEdge = 'left' | 'right' | 'top' | 'bottom';
export type GapUnit = 'px' | '%';

export interface PositionLink {
	sourceId: string;
	edge: BaseEdge;
	targetId: string;
	targetEdge: BaseEdge;
	value: number;
	unit: GapUnit;
	raw: string;
}

export interface PositionNode {
	id: string;
	tag: string;
	indices: number[];
	attrs: Record<string, string>;
}

interface PositionedNode extends PositionNode {
	rect: Rect;
}

const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const;
const edges = ['left', 'right', 'top', 'bottom'] as const;
const horizontal = (edge: BaseEdge) => edge === 'left' || edge === 'right';

export function extractPositionLinks(attrs: Record<string, string>, sourceId: string): PositionLink[] {
	return edges.flatMap(edge => {
		const raw = attrs[edge];
		const targetId = referenceOf(raw);
		if (!targetId || !validPosition(raw.trim())) {
			return [];
		}
		const gap = raw.slice(raw.indexOf(':') + 1).trim();
		return [{
			sourceId, edge, targetId, targetEdge: opposite[edge],
			value: Number.parseFloat(gap), unit: gap.endsWith('%') ? '%' : 'px', raw,
		}];
	});
}

export function chooseLinkEdge(source: Rect, target: Rect, sourceAttrs: Record<string, string>) {
	const dx = source.x + source.width / 2 - target.x - target.width / 2;
	const dy = source.y + source.height / 2 - target.y - target.height / 2;
	const xGap = Math.abs(dx) - (source.width + target.width) / 2;
	const yGap = Math.abs(dy) - (source.height + target.height) / 2;
	const alongX = xGap >= 0 || yGap >= 0 ? xGap >= yGap : Math.abs(dx) >= Math.abs(dy);
	const edge: BaseEdge = alongX ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom');
	return { edge, clear: edgeToClear(edge, sourceAttrs) };
}

function edgeToClear(edge: BaseEdge, attrs: Record<string, string>) {
	const dimension = horizontal(edge) ? 'width' : 'height';
	const other = opposite[edge];
	return attrs[dimension]?.trim() && attrs[other]?.trim() ? other : undefined;
}

export function gapExtent(target: Rect, edge: BaseEdge) {
	return horizontal(edge) ? target.width : target.height;
}

export function gapInPixels(source: Rect, target: Rect, edge: BaseEdge) {
	switch (edge) {
		case 'left': return source.x - (target.x + target.width);
		case 'right': return target.x - (source.x + source.width);
		case 'top': return source.y - (target.y + target.height);
		case 'bottom': return target.y - (source.y + source.height);
	}
}

const decimal = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 21 });

export function formatLinkValue(targetId: string, value: number, unit: GapUnit) {
	return targetId + ':' + decimal.format(Number(value.toFixed(2)) || 0) + (unit === '%' ? '%' : '');
}

export function positionLink(source: PositionedNode, target: PositionedNode, edge: BaseEdge): PositionLink {
	const raw = formatLinkValue(target.id, gapInPixels(source.rect, target.rect, edge), 'px');
	return { sourceId: source.id, edge, targetId: target.id, targetEdge: opposite[edge], value: Number(raw.slice(raw.indexOf(':') + 1)), unit: 'px', raw };
}

type ReferenceNode = Pick<PositionNode, 'id' | 'attrs'>;

function references({ attrs }: ReferenceNode) {
	return coordinates.flatMap(edge => {
		const id = referenceOf(attrs[edge]);
		return id && validPosition(attrs[edge].trim()) ? [{ edge, id }] : [];
	});
}

function dependencies(siblings: readonly PositionNode[], targetId: string) {
	const byId = new Map(siblings.map(node => [node.id, node]));
	const visited = new Set<string>();
	const pending = [targetId];
	while (pending.length) {
		const id = pending.pop()!;
		const node = byId.get(id);
		if (node && !visited.has(id)) {
			visited.add(id);
			pending.push(...references(node).map(ref => ref.id));
		}
	}
	return visited;
}

export function wouldCycle(siblings: readonly PositionNode[], sourceId: string, _edge: BaseEdge, targetId: string) {
	return sourceId === targetId || dependencies(siblings, targetId).has(sourceId);
}

export const cycleMessage = '서로 참조하는 순환 연결은 만들 수 없습니다.';
const editError = '상대좌표를 수정할 수 없습니다. Source에서 컴포넌트의 좌표를 확인해 주세요.';

function zOrderMovePlan(xml: string, siblings: readonly PositionNode[], sourceIndex: number, targetIndex: number): TextEditPlan[] {
	if (targetIndex <= sourceIndex) {
		return [];
	}
	const closure = dependencies(siblings, siblings[targetIndex].id);
	const source = siblings[sourceIndex];
	const moved = siblings.slice(sourceIndex + 1).filter(node => closure.has(node.id));
	const plans = moved.map(node => moveElement(xml, node.indices, source.indices));
	// All elements move to the same position. Combine inserts so the editor
	// receives disjoint ranges and the chain keeps its original sibling order.
	const start = plans[0]?.[0]?.start;
	if (start === undefined || plans.some(plan => plan.length !== 2 || plan[0].start !== start || plan[0].end !== start)) {
		return [];
	}
	return [{ start, end: start, text: plans.map(plan => plan[0].text).join('') }, ...plans.map(plan => plan[1])];
}

interface LinkPlan {
	edits: TextEditPlan[];
	link?: PositionLink;
	zOrderChanged: boolean;
	error?: string;
}

export function planLinkPosition(xml: string, siblings: readonly PositionedNode[], sourceId: string, targetId: string, preferredEdge?: BaseEdge): LinkPlan {
	const sourceIndex = siblings.findIndex(node => node.id === sourceId);
	const targetIndex = siblings.findIndex(node => node.id === targetId);
	const source = siblings[sourceIndex];
	const target = siblings[targetIndex];
	const fail = (error: string): LinkPlan => ({ edits: [], zOrderChanged: false, error });
	if (!source || !target) {
		return fail(editError);
	}
	const edge = preferredEdge ?? chooseLinkEdge(source.rect, target.rect, source.attrs).edge;
	if (wouldCycle(siblings, sourceId, edge, targetId)) {
		return fail(cycleMessage);
	}
	const link = positionLink(source, target, edge);
	const clear = edgeToClear(edge, source.attrs);
	const changes = { [edge]: link.raw, ...(clear && { [clear]: undefined }) };
	const attrs = planAttributes(xml, source.indices, source.tag, changes);
	const zOrder = zOrderMovePlan(xml, siblings, sourceIndex, targetIndex);
	if (!attrs.length || (targetIndex > sourceIndex && !zOrder.length)) {
		return fail(editError);
	}
	return { edits: [...zOrder, ...attrs].sort((a, b) => a.start - b.start), link, zOrderChanged: zOrder.length > 0 };
}

export function planUpdateLinkGap(xml: string, source: PositionNode, edge: BaseEdge, targetId: string, value: number, unit: GapUnit) {
	return Number.isFinite(value) ? planAttributes(xml, source.indices, source.tag, { [edge]: formatLinkValue(targetId, value, unit) }) : [];
}

export function planUnlinkPosition(xml: string, rect: Rect, parent: { width: number; height: number }, source: PositionNode, edge: BaseEdge) {
	const px = { left: rect.x, top: rect.y, right: parent.width - rect.x - rect.width, bottom: parent.height - rect.y - rect.height }[edge];
	return Number.isFinite(px) ? planAttributes(xml, source.indices, source.tag, { [edge]: decimal.format(px || 0) }) : [];
}

export function zOrderViolation(siblings: readonly ReferenceNode[], movedIndex: number, targetIndex: number, position: 'before' | 'after') {
	if (!siblings[movedIndex] || !siblings[targetIndex] || movedIndex === targetIndex) {
		return;
	}
	const ordered = [...siblings];
	const [moved] = ordered.splice(movedIndex, 1);
	ordered.splice(targetIndex - Number(movedIndex < targetIndex) + Number(position === 'after'), 0, moved);
	const indices = new Map(ordered.map((node, index) => [node.id, index]));
	for (const [index, node] of ordered.entries()) {
		const invalid = references(node).find(ref => (indices.get(ref.id) ?? -1) >= index);
		if (invalid) {
			return `상대좌표(${node.id}.${invalid.edge} → ${invalid.id}) 때문에 순서를 바꿀 수 없습니다. 먼저 연결을 해제해 주세요.`;
		}
	}
}
