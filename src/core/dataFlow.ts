// Layout from ForWebsquare5 2d25d28 (src/core/dataFlow.ts).
// 화면의 서버 통신 흐름을 ERD 그림으로 만든다: 요청 Dataset → URL → 응답 Dataset.
import { analyzeFormCalls, parseDatasetBindings } from './calls';
import { dataObjectSources, formScopes } from './nexacroData';
import { layoutFlat, occupiedBoxes, snap, snapUp, textCols } from './erdLayout';
import type { NoteColor, ShapeKind, TableLink, UsedGroup, UsedShape, UsedTables } from './tables';
import type { TransactionWrapper } from './wrappers';

interface FlowDataset {
	id: string;
	missing: boolean;
	path?: string;
	targets?: { text: string; label: string }[];
}
export interface TransactionFlow {
	kind: 'transaction' | 'dataObject';
	/** svcId 또는 DataObject ID. 문자열로 읽지 못하면 빈 값 */
	id: string;
	objectId?: string;
	url: string;
	/** url을 문자열로 읽지 못했을 때 Script에 적힌 식 */
	urlSource?: string;
	/** 폼 쪽 Dataset */
	request: FlowDataset[];
	response: FlowDataset[];
	callback: string;
}

export function nexacroDataFlow(
	xfdlXml: string,
	script: string,
	wrappers: readonly TransactionWrapper[] = [],
	globalDatasets: readonly string[] = [],
): TransactionFlow[] {
	const scopes = formScopes(xfdlXml);
	const analysis = analyzeFormCalls(script, wrappers);
	const objects = scopes.flatMap(scope => scope.objects);
	const known = new Set([...globalDatasets, ...objects.filter(({ element }) => element.name === 'Dataset').map(({ id, path }) => path ?? id)]);
	const datasets = (value: string | undefined, direction: 'in' | 'out') =>
		parseDatasetBindings(value ?? '', direction).map(({ localId: id }) => ({ id, missing: !known.has(id) }));
	const transactions = analysis.transactions.map((call): TransactionFlow => ({
		kind: 'transaction', id: call.svcId ?? '', url: call.url ?? '',
		...call.dynamic?.url && { urlSource: call.dynamic.url.replace(/\s+/g, ' ') },
		request: datasets(call.inDatasets, 'in'), response: datasets(call.outDatasets, 'out'), callback: call.callback ?? '',
	}));

	const bound = new Map<string, FlowDataset[]>();
	const targets = new Map<string, { text: string; label: string }[]>();
	const reference = (prefix: string, name: string) => prefix + name.trim().replace(/^@/, '');
	const addTarget = (dataset: string, text: string, label = '') => {
		const list = targets.get(dataset) ?? [];
		if (!list.some(t => t.text === text)) { list.push({ text, label }); }
		targets.set(dataset, list);
	};
	for (const { prefix, components, binds } of scopes) {
		for (const { element, path } of components) {
			if (element.name !== 'Grid') { continue; }
			const name = element.attribs.binddataset;
			if (name) { addTarget(reference(prefix, name), 'Grid ' + path); }
			for (const setter of analysis.bindings) {
				if (setter.property === 'binddataset' && setter.target === path) { addTarget(reference('', setter.value), 'Grid ' + path); }
			}
		}
		for (const { id, element } of binds) {
			const { datasetid, columnid, compid, propid } = element.attribs;
			if (datasetid) {
				addTarget(reference(prefix, datasetid), 'BindItem ' + prefix + id,
					[columnid, [compid, propid].filter(Boolean).join('.')].filter(Boolean).join(' → '));
			}
		}
	}
	for (const { prefix, objects: members } of scopes) {
		for (const { element, path, id } of members) {
			if (element.name !== 'Dataset') { continue; }
			const local = path ?? id;
			const { binddataobject, dataobjectpath } = element.attribs;
			const sources = new Set(binddataobject ? [reference(prefix, binddataobject)] : []);
			const paths = new Set(dataobjectpath ? [dataobjectpath] : []);
			for (const { target, property, value, handler } of analysis.bindings) {
				if (target !== local || !value) { continue; }
				if (property === 'dataobjectpath') { paths.add(value); }
				if (property !== 'binddataobject') { continue; }
				// In a DataObject event, the first callback parameter is the sending object.
				const param = analysis.symbols.find(s => s.name === handler)?.params[0];
				if (handler && param && [param, param + '.id', param + '.name'].includes(value)) {
					for (const obj of objects) {
						if (obj.element.name === 'DataObject' && Object.entries(obj.element.attribs).some(([k, v]) => k.startsWith('on') && v === handler)) {
							sources.add(obj.path ?? obj.id);
						}
					}
				} else { sources.add(reference('', value)); }
			}
			for (const source of sources) {
				const list = bound.get(source) ?? [];
				list.push({ id: local, missing: false, path: [...paths].join(' / '), targets: targets.get(local) });
				bound.set(source, list);
			}
		}
	}
	const flows = dataObjectSources(scopes, analysis.dataObjects).map(({ objectId, call, url }): TransactionFlow => ({
		kind: 'dataObject', id: call?.svcId || objectId, url, request: [], response: bound.get(objectId) ?? [], callback: '',
		...call?.kind === 'request' && { objectId },
		...call?.dynamic?.url && { urlSource: call.dynamic.url },
	}));
	return [...transactions, ...flows];
}

const FLOW_PREFIX = 'flow-';
const isFlowId = (id: string) => id.startsWith(FLOW_PREFIX);
const ITEM_H = 48;
const ITEM_GAP = 16;
const PAD_X = 32;
const PAD_TOP = 48;
const PAD_BOTTOM = 32;
const COLUMN_GAP = 64;
const FLOW_GAP = 48;

type FlowCard = Pick<UsedShape, 'kind' | 'text' | 'color'>;
/** 흐름 하나에서 그릴 것과 그 노드 ID */
interface FlowPlan {
	title: string;
	action: FlowCard;
	request: FlowCard[];
	response: FlowCard[];
	outerId: string;
	requestId: string;
	responseId: string;
	actionId: string;
	inIds: string[];
	outIds: string[];
	links: TableLink[];
	local: boolean;
}
interface Drawing { groups: UsedGroup[]; shapes: UsedShape[] }

function planFlow(flow: TransactionFlow, index: number, usedKeys: Set<string>): FlowPlan {
	const baseKey = `${flow.kind}-${flow.id || index}`;
	let key = baseKey;
	for (let n = 2; usedKeys.has(key); n++) {
		key = `${baseKey}-${n}`;
	}
	usedKeys.add(key);
	const card = (kind: ShapeKind, text: string, color: NoteColor): FlowCard => ({ kind, text, color });
	const cards = (datasets: FlowDataset[]) => datasets.map(({ id, missing }) =>
		missing ? card('rect', `[미등록 Dataset]\n${id}`, 'orange') : card('dataset', id, 'gray'));
	const object = flow.kind === 'dataObject';
	const local = object && !flow.url && !flow.urlSource && !flow.objectId;
	const endpoint = flow.url ? card('controller', flow.url, 'blue') : card('transaction', flow.urlSource ?? '(URL 없음)', 'blue');
	const request = object ? local ? [] : [endpoint] : cards(flow.request);
	const response = cards(flow.response);
	const actionId = `${FLOW_PREFIX}act-${key}`;
	const inIds = request.map((_, i) => `${FLOW_PREFIX}in-${key}/${i}`);
	const outIds = response.map((_, i) => `${FLOW_PREFIX}out-${key}/${i}`);
	const links = inIds.map((from): TableLink => ({ from, to: actionId, arrow: 'end', label: '' }));
	flow.response.forEach(({ path, targets }, index) => {
		const dataset = outIds[index];
		links.push({ from: actionId, to: dataset, arrow: 'end', label: path ?? '' });
		for (const target of targets ?? []) {
			const to = `${FLOW_PREFIX}out-${key}/${outIds.length}`;
			outIds.push(to);
			response.push(card('rect', target.text, 'gray'));
			links.push({ from: dataset, to, arrow: 'end', label: target.label });
		}
	});
	return {
		title: flow.id || '(svcId 없음)',
		action: object ? card('dataObject', flow.objectId ?? flow.id, 'gray') : endpoint,
		request, response, local, links, actionId, inIds, outIds,
		outerId: `${FLOW_PREFIX}box-${key}`,
		requestId: `${FLOW_PREFIX}req-${key}`,
		responseId: `${FLOW_PREFIX}res-${key}`,
	};
}

/** 같은 구성으로 이미 그려져 있으면 그 그림(사용자가 옮긴 자리·크기). 구성이 바뀌었으면 undefined */
function keepDrawing(plan: FlowPlan, groups: ReadonlyMap<string, UsedGroup>, shapes: ReadonlyMap<string, UsedShape>): Drawing | undefined {
	const keptGroups = [plan.outerId, plan.requestId, plan.responseId].flatMap(id => groups.get(id) ?? []);
	const cards = [plan.action, ...plan.request, ...plan.response];
	const keptShapes = [plan.actionId, ...plan.inIds, ...plan.outIds].flatMap((id, i) => {
		const shape = shapes.get(id);
		return shape && shape.kind === cards[i].kind && shape.text === cards[i].text ? [shape] : [];
	});
	const removed = [[plan.inIds, 'in'], [plan.outIds, 'out']] as const;
	const key = plan.outerId.slice(`${FLOW_PREFIX}box-`.length);
	return keptGroups.length === (plan.local ? 2 : 3) && keptShapes.length === cards.length
		&& !removed.some(([ids, side]) => shapes.has(`${FLOW_PREFIX}${side}-${key}/${ids.length}`))
		? { groups: keptGroups, shapes: keptShapes }
		: undefined;
}

type Box = Pick<UsedGroup, 'x' | 'y' | 'w' | 'h'>;
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Request → URL → Response 3열을 (x, y)에 새로 그린다 */
function drawFlow(plan: FlowPlan, x: number, y: number, itemW: number, actionW: number): Drawing {
	const column = (ids: string[]) => layoutFlat(ids.map(id => ({ id, w: itemW, h: ITEM_H })), [], { nodesep: ITEM_GAP });
	const request = column(plan.inIds);
	const response = layoutFlat(plan.outIds.map(id => ({ id, w: itemW, h: ITEM_H })), plan.links, { nodesep: ITEM_GAP, ranksep: COLUMN_GAP });
	const innerH = Math.max(request.height, response.height, ITEM_H);
	const side = { w: PAD_X * 2 + itemW, h: snapUp(PAD_TOP + innerH + PAD_BOTTOM) };
	const right = { ...side, w: Math.max(side.w, PAD_X * 2 + response.width) };
	const row = layoutFlat(
		[...plan.local ? [] : [{ id: plan.requestId, ...side }], { id: plan.actionId, w: actionW, h: ITEM_H }, { id: plan.responseId, ...right }],
		[{ from: plan.requestId, to: plan.actionId }, { from: plan.actionId, to: plan.responseId }],
		{ ranksep: COLUMN_GAP },
	);
	const at = (id: string) => {
		const position = row.positions.get(id)!;
		return { x: x + PAD_X + position.x, y: y + PAD_TOP + position.y };
	};
	const cards = (ids: string[], items: FlowCard[], groupId: string, inner: typeof request) => {
		if (!ids.length) { return []; }
		const group = at(groupId);
		const offsetY = PAD_TOP + snap((innerH - inner.height) / 2);
		return ids.map((id, i): UsedShape => {
			const position = inner.positions.get(id)!;
			return { id, ...items[i], x: group.x + PAD_X + position.x, y: group.y + offsetY + position.y, w: itemW, h: ITEM_H };
		});
	};
	return {
		groups: [
			{ id: plan.outerId, title: plan.title, color: 'blue', x, y, w: snapUp(PAD_X * 2 + row.width), h: snapUp(PAD_TOP + row.height + PAD_BOTTOM) },
			...plan.local ? [] : [{ id: plan.requestId, title: 'Request', color: 'red' as const, ...at(plan.requestId), ...side }],
			{ id: plan.responseId, title: 'Response', color: 'green', ...at(plan.responseId), ...right },
		],
		shapes: [
			{ id: plan.actionId, ...plan.action, ...at(plan.actionId), w: actionW, h: ITEM_H },
			...cards(plan.inIds, plan.request, plan.requestId, request),
			...cards(plan.outIds, plan.response, plan.responseId, response),
		],
	};
}

/**
 * 데이터 흐름을 ERD의 그룹·도형·선으로 만든다. ids: 그린 노드.
 * 구성이 그대로인 흐름은 사용자가 옮긴 자리를 유지하고, 없어진 흐름은 지우며, 새 흐름은 기존 그림과 겹치지 않는 빈자리에 둔다
 */
export function applyDataFlow(current: UsedTables, flows: TransactionFlow[]): { data: UsedTables; ids: string[] } {
	const own = {
		...current,
		groups: current.groups.filter(group => !isFlowId(group.id)),
		shapes: current.shapes.filter(shape => !isFlowId(shape.id)),
	};
	const groupById = new Map(current.groups.map(group => [group.id, group]));
	const shapeById = new Map(current.shapes.map(shape => [shape.id, shape]));
	const usedKeys = new Set<string>();
	const plans = flows.map((flow, i) => planFlow(flow, i, usedKeys));

	// 여러 흐름이 위아래로 놓일 때 열 폭을 맞춘다
	const width = (cards: FlowCard[]) => Math.max(192, ...cards.map(({ text }) => snapUp(textCols(text) * 8 + 32)));
	const itemW = width(plans.flatMap(plan => [...plan.request, ...plan.response]));
	const actionW = width(plans.map(plan => plan.action));

	// 새 흐름은 이미 그린 흐름 아래에, 없으면 다른 그림 오른쪽에 둔다
	const drawn = plans.flatMap(plan => groupById.get(plan.outerId) ?? []);
	const occupied = occupiedBoxes(own);
	const newX = drawn.length ? drawn[0].x : occupied.length ? snap(Math.max(...occupied.map(box => box.x + box.w)) + 96) : 80;
	let newY = drawn.length ? snap(Math.max(...drawn.map(group => group.y + group.h)) + FLOW_GAP)
		: occupied.length ? snap(Math.min(...occupied.map(box => box.y))) : 128;

	const boxes = new Map(drawn.map(group => [group.id, group]));
	const groups: UsedGroup[] = [];
	const shapes: UsedShape[] = [];
	const links: TableLink[] = [];
	for (const plan of plans) {
		let drawing = keepDrawing(plan, groupById, shapeById);
		if (!drawing) {
			const others = [...boxes.values()].filter(box => box.id !== plan.outerId);
			const previous = boxes.get(plan.outerId);
			// 구성이 바뀐 흐름은 있던 자리에서 다시 그리고, 커져서 다른 흐름과 겹치면 빈자리로 옮긴다
			drawing = previous && drawFlow(plan, previous.x, previous.y, itemW, actionW);
			if (!drawing || others.some(box => overlaps(box, drawing!.groups[0]))) {
				drawing = drawFlow(plan, newX, newY, itemW, actionW);
				for (let hit; (hit = [...occupied, ...others].find(box => overlaps(box, drawing!.groups[0])));) {
					newY = snapUp(hit.y + hit.h) + FLOW_GAP;
					drawing = drawFlow(plan, newX, newY, itemW, actionW);
				}
				newY += drawing.groups[0].h + FLOW_GAP;
			}
			boxes.set(plan.outerId, drawing.groups[0]);
		}
		groups.push(...drawing.groups);
		shapes.push(...drawing.shapes);
		links.push(...plan.links);
	}

	const linkable = new Set([...own.tables, ...own.memos, ...own.shapes, ...shapes].map(node => node.id));
	const ownLinks = current.links.filter(({ from, to }) => linkable.has(from) && linkable.has(to) && !(isFlowId(from) && isFlowId(to)));
	return {
		data: { ...own, groups: [...own.groups, ...groups], shapes: [...own.shapes, ...shapes], links: [...ownLinks, ...links] },
		ids: [...groups, ...shapes].map(node => node.id),
	};
}
