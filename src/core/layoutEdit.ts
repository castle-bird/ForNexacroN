import { isTag, type Element } from 'domhandler';
import {
	decodeAttribute, elementAt, encodeAttribute, insertChildren, moveElement, planAttributes, removeElement,
} from './designEdit';
import type { TextEditPlan } from './xfdl';

type Changes = Record<string, string | undefined>;

function attribute(node: Element, key: string): string {
	return decodeAttribute(node.attribs[key] ?? '');
}

function selfClosing(tag: string, attrs: Changes): string {
	const serialized = Object.entries(attrs)
		.map(([key, value]) => value === undefined ? '' : ` ${key}="${encodeAttribute(value)}"`).join('');
	return `<${tag}${serialized}/>`;
}

const xmlName = /^[\p{L}_:][\p{L}\p{N}\p{M}_.:\-]*$/u;

export function planLayoutOverride(xml: string, layoutPath: number[], tag: string, id: string, values: Changes): TextEditPlan[] {
	const layout = elementAt(xml, layoutPath);
	if (layout?.name !== 'Layout' || !id.trim() || !xmlName.test(tag)) {
		return [];
	}
	const changes = Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'id' && xmlName.test(key)));
	const children = layout.children.filter(isTag);
	const target = children.findIndex(node => attribute(node, 'id') === id);
	if (target >= 0) {
		return planAttributes(xml, [...layoutPath, target], tag, changes);
	}
	const parent = layout.parent;
	if (parent && isTag(parent) && parent.name === 'Layouts') {
		const layouts = parent.children.filter(isTag).filter(node => node.name === 'Layout');
		const base = layouts.find(node => ['', 'default'].includes(attribute(node, 'name'))) ?? layouts[0];
		if (base === layout || !base?.children.filter(isTag).some(node => node.name === tag && attribute(node, 'id') === id)) {
			return [];
		}
	}
	return insertChildren(xml, layoutPath, 'Layout', [selfClosing(tag, { id, ...changes })]);
}

export function planAddLayout(
	xml: string, layoutsPath: number[],
	spec: { name: string; width: number; height: number; screenid?: string; mobileorientation?: string },
): TextEditPlan[] {
	const layouts = elementAt(xml, layoutsPath);
	if (layouts?.name !== 'Layouts') {
		return [];
	}
	const { width, height, screenid, mobileorientation } = spec;
	const name = spec.name.trim();
	if (!name || name === 'default') {
		throw new Error('기본 레이아웃과 다른 이름을 입력해 주세요.');
	}
	if (layouts.children.filter(isTag).some(node => node.name === 'Layout' && attribute(node, 'name') === name)) {
		throw new Error('이미 같은 이름의 레이아웃이 있습니다.');
	}
	if (!Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(height) || height <= 0) {
		throw new Error('레이아웃의 너비와 높이는 양의 정수로 입력해 주세요.');
	}
	return insertChildren(xml, layoutsPath, 'Layouts', [
		selfClosing('Layout', { name, width: String(width), height: String(height), screenid, mobileorientation }),
	]);
}

const layoutAttributes = new Set([
	'width', 'height', 'type', 'stepcount', 'horizontalgap', 'verticalgap', 'spacing',
	'flexmainaxisalign', 'flexcrossaxisalign', 'flexwrap', 'flexcrossaxiswrapalign',
	'tabletemplate', 'tabledirection', 'screenid', 'mobileorientation',
]);

export function planUpdateLayout(xml: string, layoutPath: number[], values: Changes): TextEditPlan[] {
	const changes = Object.fromEntries(Object.entries(values).filter(([key]) => layoutAttributes.has(key)));
	return planAttributes(xml, layoutPath, 'Layout', changes);
}

function panelContents(xml: string, panelPath: number[]) {
	const panel = elementAt(xml, panelPath);
	if (panel?.name !== 'Panel') {
		return;
	}
	const children = panel.children.filter(isTag);
	const index = children.findIndex(node => node.name === 'Contents');
	return { panel, contents: children[index], path: [...panelPath, index] };
}

export function parsePanelItems(xml: string, panelPath: number[]): { id: string; componentid: string; path: number[] }[] {
	const section = panelContents(xml, panelPath);
	return section?.contents?.children.filter(isTag).flatMap((node, index) =>
		node.name === 'PanelItem' ? [{
			id: attribute(node, 'id'), componentid: attribute(node, 'componentid'), path: [...section.path, index],
		}] : []) ?? [];
}

export function planAddPanelItem(xml: string, panelPath: number[], componentId: string): TextEditPlan[] {
	const section = panelContents(xml, panelPath);
	if (!section || !componentId.trim()) {
		return [];
	}
	const items = parsePanelItems(xml, panelPath);
	if (items.some(item => item.componentid === componentId)) {
		throw new Error('이 컴포넌트는 이미 패널에 연결되어 있습니다.');
	}
	const ids = new Set(items.map(item => item.id));
	let index = 0;
	let id = 'PanelItem00';
	while (ids.has(id)) {
		id = 'PanelItem' + String(++index).padStart(2, '0');
	}
	const item = selfClosing('PanelItem', { id, componentid: componentId });
	if (section.contents) {
		return insertChildren(xml, section.path, 'Contents', [item]);
	}
	const start = section.panel.startIndex ?? 0;
	const indent = /^[\t ]*/.exec(xml.slice(xml.lastIndexOf('\n', start - 1) + 1, start))?.[0] ?? '';
	return insertChildren(xml, panelPath, 'Panel', ['<Contents>', (indent.includes('\t') ? '\t' : '  ') + item, '</Contents>']);
}

export function planRemovePanelItem(xml: string, panelPath: number[], componentId: string): TextEditPlan[] {
	const target = parsePanelItems(xml, panelPath).find(item => item.componentid === componentId);
	const edit = target && removeElement(xml, target.path, 'PanelItem');
	return edit ? [edit] : [];
}

export function planMovePanelItem(
	xml: string, panelPath: number[], fromComponentId: string, toComponentId: string, position: 'before' | 'after',
): TextEditPlan[] {
	const items = parsePanelItems(xml, panelPath);
	const from = items.find(item => item.componentid === fromComponentId);
	const to = items.find(item => item.componentid === toComponentId);
	return from && to ? moveElement(xml, from.path, to.path, position) : [];
}

export function resolveStep(raw: string | undefined, stepCount: number): number {
	const value = raw?.trim() ?? '';
	if (value === '-1') {
		return -1;
	}
	const step = /^\d+$/.test(value) ? Number(value) : 0;
	return Number.isSafeInteger(step) && step < stepCount ? step : 0;
}
