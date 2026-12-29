import { positionChanges } from './designEdit';
import { layoutRects, type Rect } from './layout';

export type AlignKind = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'width' | 'height' | 'columns' | 'rows';

/** Lines up rectangles with the first one. `columns` and `rows` make the gaps between them equal. */
export function alignRects(rects: Rect[], kind: AlignKind): Rect[] {
	const [base] = rects;
	if (kind === 'columns' || kind === 'rows') {
		return kind === 'columns' ? distribute(rects, 'x', 'width') : distribute(rects, 'y', 'height');
	}
	return rects.map(rect => {
		switch (kind) {
			case 'left': return { ...rect, x: base.x };
			case 'center': return { ...rect, x: Math.round(base.x + (base.width - rect.width) / 2) };
			case 'right': return { ...rect, x: base.x + base.width - rect.width };
			case 'top': return { ...rect, y: base.y };
			case 'middle': return { ...rect, y: Math.round(base.y + (base.height - rect.height) / 2) };
			case 'bottom': return { ...rect, y: base.y + base.height - rect.height };
			case 'width': return { ...rect, width: base.width };
			case 'height': return { ...rect, height: base.height };
		}
	});
}

// The outer two stay in place.
function distribute(rects: Rect[], axis: 'x' | 'y', size: 'width' | 'height'): Rect[] {
	const order = rects.map((_, index) => index).sort((a, b) => rects[a][axis] - rects[b][axis]);
	const first = rects[order[0]];
	const last = rects[order[order.length - 1]];
	const used = rects.reduce((sum, rect) => sum + rect[size], 0);
	const gap = (last[axis] + last[size] - first[axis] - used) / (rects.length - 1);
	const result = [...rects];
	let at = first[axis];
	for (const index of order) {
		result[index] = { ...rects[index], [axis]: Math.round(at) };
		at += rects[index][size] + gap;
	}
	result[order[order.length - 1]] = last;
	return result;
}

export interface Bounds {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export function unionOf(boxes: Bounds[]): Bounds {
	return {
		left: Math.min(...boxes.map(box => box.left)), top: Math.min(...boxes.map(box => box.top)),
		right: Math.max(...boxes.map(box => box.right)), bottom: Math.max(...boxes.map(box => box.bottom)),
	};
}

export interface Guide {
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

/**
 * Position attributes that put components of one Layout at the given rectangles.
 * A component can refer to another one that moves too, so this repeats until nothing is off.
 * Returns undefined when they cannot get there, e.g. because of a minimum size.
 */
export function planRects(
	items: Record<string, string>[], parent: { width: number; height: number }, targets: ReadonlyMap<string, Rect>,
): Map<string, Record<string, string>> | undefined {
	const result = new Map<string, Record<string, string>>();
	const attributes = items.map(item => ({ ...item }));
	for (let pass = 0; pass <= targets.size; pass++) {
		let settled = true;
		for (const [index, item] of attributes.entries()) {
			const target = targets.get(item.id);
			if (!target) {
				continue;
			}
			const rects = layoutRects(attributes, parent.width, parent.height, new Set());
			const now = rects[index];
			// Percentages leave tiny remainders.
			const pick = (key: keyof Rect) => Math.abs(target[key] - now[key]) < 0.001 ? now[key] : target[key];
			const next = { x: pick('x'), y: pick('y'), width: pick('width'), height: pick('height') };
			const changes = positionChanges(item, now, next, parent, new Map(attributes.map((other, at) => [other.id, rects[at]])));
			if (!changes) {
				return undefined;
			}
			if (Object.keys(changes).length) {
				settled = false;
				Object.assign(item, changes);
				result.set(item.id, { ...result.get(item.id), ...changes });
			}
		}
		if (settled) {
			break;
		}
	}
	const reached = layoutRects(attributes, parent.width, parent.height, new Set());
	if (attributes.some(({ id }, index) => {
		const target = targets.get(id);
		// Percentages are rounded, so a pixel off is close enough.
		return target && (Object.keys(target) as (keyof Rect)[]).some(key => Math.abs(target[key] - reached[index][key]) > 1);
	})) {
		return undefined;
	}
	for (const item of items) {
		const changes = Object.entries(result.get(item.id) ?? {}).filter(([key, value]) => item[key] !== value);
		result.delete(item.id);
		if (changes.length) {
			result.set(item.id, Object.fromEntries(changes));
		}
	}
	return result;
}

const near = (box: Bounds, start: 'left' | 'top', end: 'right' | 'bottom', handle: string) => {
	const [a, b] = start === 'left' ? ['w', 'e'] : ['n', 's'];
	return [
		...!handle || handle.includes(a) ? [box[start]] : [],
		...handle ? [] : [(box[start] + box[end]) / 2],
		...!handle || handle.includes(b) ? [box[end]] : [],
	];
};

/**
 * Pulls a box that is being moved, or the edges being resized, onto the edges and centers of its neighbours.
 * Returns the correction and the lines to draw.
 */
export function snapBox(box: Bounds, neighbours: Bounds[], handle: string, reach: number): { dx: number; dy: number; guides: Guide[] } {
	const axis = (start: 'left' | 'top', end: 'right' | 'bottom') => {
		let best: { shift: number; at: number } | undefined;
		for (const mine of near(box, start, end, handle)) {
			for (const other of neighbours) {
				for (const at of [other[start], (other[start] + other[end]) / 2, other[end]]) {
					const shift = at - mine;
					if (Math.abs(shift) <= reach && (!best || Math.abs(shift) < Math.abs(best.shift))) {
						best = { shift, at };
					}
				}
			}
		}
		return best;
	};
	const x = axis('left', 'right');
	const y = axis('top', 'bottom');
	const dx = x ? Math.round(x.shift) : 0;
	const dy = y ? Math.round(y.shift) : 0;
	const moved = { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy };
	const guides: Guide[] = [];
	if (x) {
		const touching = neighbours.filter(other => [other.left, (other.left + other.right) / 2, other.right].includes(x.at));
		const ends = [moved, ...touching];
		guides.push({ x1: x.at, x2: x.at, y1: Math.min(...ends.map(end => end.top)), y2: Math.max(...ends.map(end => end.bottom)) });
	}
	if (y) {
		const touching = neighbours.filter(other => [other.top, (other.top + other.bottom) / 2, other.bottom].includes(y.at));
		const ends = [moved, ...touching];
		guides.push({ y1: y.at, y2: y.at, x1: Math.min(...ends.map(end => end.left)), x2: Math.max(...ends.map(end => end.right)) });
	}
	return { dx, dy, guides };
}
