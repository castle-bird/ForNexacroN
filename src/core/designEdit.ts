import { isTag } from 'domhandler';
import { parseXmlDom, type TextEditPlan } from './xfdl';
import type { Rect } from './layout';

export const coordinates = ['left', 'top', 'width', 'height', 'right', 'bottom'] as const;
const position = /^(?:([^:]+):)?([+-]?(?:\d+(?:\.\d*)?|\.\d+))(px|%)?$/;

export function validPosition(value: string): boolean {
	const match = position.exec(value);
	return Boolean(match && Number.isFinite(Number(match[2])));
}

// Convert pixel deltas back to the unit and anchor used by each original attribute.
export function positionChanges(
	attrs: Record<string, string>, before: Rect, after: Rect,
	parent: { width: number; height: number }, siblings: Map<string, Rect>,
): Record<string, string> | undefined {
	const changes: Record<string, string> = {};
	const dx = after.x - before.x;
	const dy = after.y - before.y;
	const dw = after.width - before.width;
	const dh = after.height - before.height;
	const deltas = { left: dx, top: dy, width: dw, height: dh, right: -dx - dw, bottom: -dy - dh };
	for (const key of coordinates) {
		if (!attrs[key] || !deltas[key]) {
			continue;
		}
		const match = position.exec(attrs[key].trim());
		if (!match) {
			return;
		}
		const [, id, number, unit = ''] = match;
		const base = id ? siblings.get(id) : parent;
		const extent = key === 'left' || key === 'width' || key === 'right' ? base?.width : base?.height;
		if (!base || (unit === '%' && !extent)) {
			return;
		}
		const amount = Number(number) + (unit === '%' ? deltas[key] * 100 / Number(extent) : deltas[key]);
		changes[key] = (id ? id + ':' : '') + Number(amount.toFixed(6)) + unit;
	}
	return changes;
}

function encodeAttribute(value: string, quote: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
		.replaceAll(quote, quote === '"' ? '&quot;' : '&apos;')
		.replaceAll('\r', '&#13;').replaceAll('\n', '&#10;').replaceAll('\t', '&#9;');
}

// Follow element indices so comments, duplicate IDs in other layouts and CDATA
// cannot redirect an edit to another component.
export function planAttributes(text: string, indices: number[], tag: string, changes: Record<string, string>): TextEditPlan[] {
	const nodes = parseXmlDom(text);
	if (nodes.some(node => node.type === 'directive' && node.name.toLowerCase() === '!doctype')) {
		return [];
	}
	let node = nodes.filter(isTag)[0];
	for (const index of indices) {
		node = node?.children.filter(isTag)[index];
	}
	if (!node || node.name !== tag || typeof node.startIndex !== 'number') {
		return [];
	}
	const edits: TextEditPlan[] = [];
	const pending = new Map(Object.entries(changes));
	const attribute = /\s+([^\s=/>]+)\s*=\s*(["'])(.*?)\2/sy;
	let offset = node.startIndex + 1 + tag.length;
	let quote = '"';
	while (pending.size) {
		attribute.lastIndex = offset;
		const match = attribute.exec(text);
		if (!match) {
			if (!/^\s*\/?>/.test(text.slice(offset))) {
				return [];
			}
			const added = [...pending].map(([name, value]) =>
				' ' + name + '=' + quote + encodeAttribute(value, quote) + quote).join('');
			edits.push({ start: offset, end: offset, text: added });
			break;
		}
		offset = attribute.lastIndex;
		quote = match[2];
		const value = pending.get(match[1]);
		if (value !== undefined) {
			const end = offset - 1;
			edits.push({ start: end - match[3].length, end, text: encodeAttribute(value, quote) });
			pending.delete(match[1]);
		}
	}
	return edits;
}
