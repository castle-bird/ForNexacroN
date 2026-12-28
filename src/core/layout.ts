export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface Axis {
	start: number;
	size: number;
}

type Attributes = Record<string, string>;

// Resolve each axis independently. A horizontal dependency can safely point
// back to its owner on the vertical axis.
function resolveAxis(items: Attributes[], extent: number, horizontal: boolean, warnings: Set<string>) {
	const [near, far, dimension] = horizontal ? ['left', 'right', 'width'] : ['top', 'bottom', 'height'];
	const byId = new Map(items.map(item => [item.id, item]));
	const solved = new Map<Attributes, Axis>();
	const visiting = new Set<Attributes>();

	function solve(item: Attributes): Axis {
		const known = solved.get(item);
		if (known) {
			return known;
		}
		visiting.add(item);
		function value(key: string): number | undefined {
			const raw = item[key]?.trim();
			if (!raw) {
				return undefined;
			}
			const match = /^(?:([^:]+):)?([+-]?(?:\d+(?:\.\d*)?|\.\d+))(px|%)?$/.exec(raw);
			if (!match) {
				warnings.add(item.id + '의 ' + key + ' 값을 해석할 수 없습니다.');
				return 0;
			}
			const [, id, number, unit] = match;
			let base = 0;
			let scale = extent;
			if (id) {
				const sibling = byId.get(id);
				if (!sibling || visiting.has(sibling)) {
					warnings.add(item.id + '의 ' + key + ' 참조를 확인해 주세요.');
					return 0;
				}
				const ref = solve(sibling);
				scale = ref.size;
				if (key === near) {
					base = ref.start + ref.size;
				} else if (key === far) {
					base = extent - ref.start;
				}
			}
			return base + (unit === '%' ? Number(number) * scale / 100 : Number(number));
		}

		const start = value(near);
		const end = value(far);
		const preferred = value(dimension) ?? extent - (start ?? 0) - (end ?? 0);
		const size = Math.max(0, value('min' + dimension) ?? 0, Math.min(preferred, value('max' + dimension) ?? Infinity));
		const axis = { start: start ?? (end === undefined ? 0 : extent - end - size), size };
		solved.set(item, axis);
		visiting.delete(item);
		return axis;
	}
	return items.map(solve);
}

export function layoutRects(items: Attributes[], width: number, height: number, warnings: Set<string>): Rect[] {
	const horizontal = resolveAxis(items, width, true, warnings);
	const vertical = resolveAxis(items, height, false, warnings);
	return items.map((_, index) => ({
		x: horizontal[index].start,
		y: vertical[index].start,
		width: horizontal[index].size,
		height: vertical[index].size,
	}));
}
