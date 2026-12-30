import { isTag } from 'domhandler';
import { parseXmlDom, type TextEditPlan } from './xfdl';
import type { Rect } from './layout';

export const coordinates = ['left', 'top', 'width', 'height', 'right', 'bottom'] as const;
const position = /^(?:([^:]+):)?([+-]?(?:\d+(?:\.\d*)?|\.\d+))(px|%)?$/;

/** The sibling ID in a relative position such as `Button00:10`. */
export function referenceOf(value: string | null | undefined): string | undefined {
	return /^\s*([^:\s]+)\s*:/.exec(value ?? '')?.[1];
}

export function validPosition(value: string): boolean {
	const match = position.exec(value);
	return Boolean(match && Number.isFinite(Number(match[2])));
}

// Convert pixel deltas back to the unit and anchor used by each original attribute.
export function positionChanges(
	attrs: Record<string, string>, before: Rect, after: Rect,
	parent: { width: number; height: number }, siblings: Map<string, Rect>, moving?: ReadonlySet<string>,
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
		if (id && moving?.has(id)) {
			continue;
		}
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

export function encodeAttribute(value: string, quote = '"'): string {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
		.replaceAll(quote, quote === '"' ? '&quot;' : '&apos;')
		.replaceAll('\r', '&#13;').replaceAll('\n', '&#10;').replaceAll('\t', '&#9;');
}

/** parseXmlDom keeps entity references intact for range-based source edits. */
export function decodeAttribute(value: string): string {
	const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
	return value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (reference, key: string) => {
		if (!key.startsWith('#')) {
			return named[key];
		}
		const point = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
		return point <= 0x10ffff ? String.fromCodePoint(point) : reference;
	});
}

// One user action can plan an edit per Dataset row, so keep the last parsed source.
let parsed: { text: string; nodes: ReturnType<typeof parseXmlDom> } | undefined;

// Follow element indices so comments, duplicate IDs in other layouts and CDATA
// cannot redirect an edit to another component.
export function elementAt(text: string, indices: number[]) {
	if (parsed?.text !== text) {
		parsed = { text, nodes: parseXmlDom(text) };
	}
	const { nodes } = parsed;
	if (nodes.some(node => node.type === 'directive' && node.name.toLowerCase() === '!doctype')) {
		return undefined;
	}
	let node = nodes.filter(isTag)[0];
	for (const index of indices) {
		node = node?.children.filter(isTag)[index];
	}
	return node;
}

// An undefined value removes the attribute.
export function planAttributes(text: string, indices: number[], tag: string, changes: Record<string, string | undefined>): TextEditPlan[] {
	const node = elementAt(text, indices);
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
				value === undefined ? '' : ' ' + name + '=' + quote + encodeAttribute(value, quote) + quote).join('');
			if (added) {
				edits.push({ start: offset, end: offset, text: added });
			}
			break;
		}
		offset = attribute.lastIndex;
		quote = match[2];
		if (pending.has(match[1])) {
			const value = pending.get(match[1]);
			const end = offset - 1;
			edits.push(value === undefined ? { start: match.index, end: offset, text: '' }
				: { start: end - match[3].length, end, text: encodeAttribute(value, quote) });
			pending.delete(match[1]);
		}
	}
	return edits;
}

/** Applies edits that belong to the same text, keeping earlier inserts before later ones at the same offset. */
export function applyPlans(text: string, edits: TextEditPlan[]) {
	return edits.map((edit, index) => ({ edit, index }))
		.sort((a, b) => b.edit.start - a.edit.start || b.edit.end - a.edit.end || b.index - a.index)
		.reduce((result, { edit }) => result.slice(0, edit.start) + edit.text + result.slice(edit.end), text);
}

export function elementRange(text: string, indices: number[], tag: string) {
	const node = elementAt(text, indices);
	if (node?.name === tag && typeof node.startIndex === 'number' && typeof node.endIndex === 'number') {
		return { start: node.startIndex, end: node.endIndex + 1 };
	}
}

const openTag = /^<(?:[^>"']|"[^"]*"|'[^']*')*>/;

export function planText(text: string, indices: number[], tag: string, value: string): TextEditPlan[] {
	const range = elementRange(text, indices, tag);
	if (!range) {
		return [];
	}
	const raw = text.slice(range.start, range.end);
	const open = openTag.exec(raw)?.[0];
	if (!open) {
		return [];
	}
	const content = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
	const cdata = /^\s*<!\[CDATA\[([^]*?)\]\]>\s*<\/[^<]*$/.exec(raw.slice(open.length));
	if (cdata && !value.includes(']]>')) {
		const start = range.start + open.length + raw.slice(open.length).indexOf('<![CDATA[') + 9;
		return [{ start, end: start + cdata[1].length, text: value }];
	}
	if (open.endsWith('/>')) {
		return [{ start: range.start + open.length - 2, end: range.end, text: '>' + content + '</' + tag + '>' }];
	}
	return [{ start: range.start + open.length, end: range.start + raw.lastIndexOf('</'), text: content }];
}

// Each line is indented one level below the parent.
function indented(text: string, start: number, lines: string[]) {
	const indent = /^[\t ]*/.exec(text.slice(text.lastIndexOf('\n', start) + 1))?.[0] ?? '';
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const childIndent = indent + (indent.includes('\t') ? '\t' : '  ');
	return { indent, eol, body: lines.map(line => childIndent + line).join(eol) };
}

/** Replaces everything inside an element. */
export function replaceChildren(text: string, indices: number[], tag: string, lines: string[]): TextEditPlan[] {
	const range = elementRange(text, indices, tag);
	const raw = range && text.slice(range.start, range.end);
	const open = raw && openTag.exec(raw)?.[0];
	if (!range || !open || open.endsWith('/>')) {
		return insertChildren(text, indices, tag, lines);
	}
	const { indent, eol, body } = indented(text, range.start, lines);
	return [{ start: range.start + open.length, end: range.start + raw.lastIndexOf('</'), text: eol + body + eol + indent }];
}

export function insertChildren(text: string, indices: number[], tag: string, lines: string[], before?: number): TextEditPlan[] {
	const range = elementRange(text, indices, tag);
	if (!range || !lines.length) {
		return [];
	}
	if (before !== undefined) {
		const child = elementAt(text, [...indices, before]);
		if (!child || typeof child.startIndex !== 'number') {
			return [];
		}
		const start = child.startIndex;
		const line = text.lastIndexOf('\n', start) + 1;
		const prefix = text.slice(line, start);
		if (prefix.trim()) {
			const { indent, eol } = indented(text, range.start, []);
			return [{ start, end: start, text: lines.length === 1 ? lines[0] : lines.join(eol + indent) + eol + indent }];
		}
		const eol = text.includes('\r\n') ? '\r\n' : '\n';
		const separator = eol + prefix;
		return [{ start, end: start, text: lines.join(separator) + separator }];
	}
	const { indent, eol, body } = indented(text, range.start, lines);
	if (text.slice(range.end - 2, range.end) === '/>') {
		return [{ start: range.end - 2, end: range.end, text: '>' + eol + body + eol + indent + '</' + tag + '>' }];
	}
	const close = text.lastIndexOf('</' + tag, range.end - 1);
	if (close <= range.start) {
		return [];
	}
	const line = text.lastIndexOf('\n', close) + 1;
	if (!text.slice(line, close).trim()) {
		return [{ start: line, end: line, text: body + eol }];
	}
	return [{ start: close, end: close, text: eol + body + eol + indent }];
}

export function removeElement(text: string, indices: number[], tag: string): TextEditPlan | undefined {
	const range = elementRange(text, indices, tag);
	if (!range) {
		return;
	}
	const line = text.lastIndexOf('\n', range.start) + 1;
	const newline = text.indexOf('\n', range.end);
	if (newline >= 0 && !text.slice(line, range.start).trim() && !text.slice(range.end, newline).trim()) {
		return { start: line, end: newline + 1, text: '' };
	}
	return { ...range, text: '' };
}

function lineSpan(text: string, start: number, end: number) {
	const lineStart = text.lastIndexOf('\n', start) + 1;
	const newline = text.indexOf('\n', end);
	const leadingOnly = !text.slice(lineStart, start).trim();
	const trailingOnly = newline >= 0 && !text.slice(end, newline).trim();
	return {
		lineStart,
		lineEnd: newline >= 0 ? newline + 1 : text.length,
		leadingOnly,
		trailingOnly,
		wholeLine: leadingOnly && trailingOnly,
		indent: leadingOnly ? text.slice(lineStart, start) : '',
	};
}

/**
 * Plans source-preserving edits to reorder a sibling element before or after another sibling
 * under the same parent. The element itself is copied as it is, because its lines can belong to CDATA.
 */
export function moveElement(
	text: string,
	from: number[],
	to: number[],
	position: 'before' | 'after' = 'before',
): TextEditPlan[] {
	if (!from.length || from.length !== to.length || from.slice(0, -1).some((value, index) => value !== to[index])) {
		return [];
	}
	const fromIndex = from[from.length - 1];
	const toIndex = to[to.length - 1];
	if (fromIndex === toIndex
		|| (position === 'before' && fromIndex === toIndex - 1)
		|| (position === 'after' && fromIndex === toIndex + 1)) {
		return [];
	}
	const sourceNode = elementAt(text, from);
	const targetNode = elementAt(text, to);
	if (!sourceNode || !targetNode
		|| typeof sourceNode.startIndex !== 'number' || typeof sourceNode.endIndex !== 'number'
		|| typeof targetNode.startIndex !== 'number' || typeof targetNode.endIndex !== 'number') {
		return [];
	}
	const fromRange = { start: sourceNode.startIndex, end: sourceNode.endIndex + 1 };
	const toRange = { start: targetNode.startIndex, end: targetNode.endIndex + 1 };
	const fromSpan = lineSpan(text, fromRange.start, fromRange.end);
	const toSpan = lineSpan(text, toRange.start, toRange.end);
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const raw = text.slice(fromRange.start, fromRange.end);
	const line = fromSpan.wholeLine ? text.slice(fromRange.start, fromSpan.lineEnd) : raw + eol;

	const removal: TextEditPlan = fromSpan.wholeLine
		? { start: fromSpan.lineStart, end: fromSpan.lineEnd, text: '' }
		: { start: fromRange.start, end: fromRange.end, text: '' };

	let insertion: TextEditPlan;
	if (position === 'before') {
		if (toSpan.leadingOnly) {
			insertion = { start: toSpan.lineStart, end: toSpan.lineStart, text: toSpan.indent + line };
		} else {
			insertion = { start: toRange.start, end: toRange.start, text: raw };
		}
	} else if (toSpan.trailingOnly) {
		insertion = { start: toSpan.lineEnd, end: toSpan.lineEnd, text: (toSpan.leadingOnly ? toSpan.indent : fromSpan.indent) + line };
	} else {
		insertion = { start: toRange.end, end: toRange.end, text: raw };
	}

	return [removal, insertion].sort((a, b) => a.start - b.start);
}
