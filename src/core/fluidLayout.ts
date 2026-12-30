import type { Rect } from './layout';

export type FluidType = 'horizontal' | 'vertical' | 'table';

export interface FluidContainerAttrs {
	type: FluidType;
	spacing?: string;
	horizontalgap?: string;
	verticalgap?: string;
	flexmainaxisalign?: string;
	flexcrossaxisalign?: string;
	flexwrap?: string;
	flexcrossaxiswrapalign?: string;
	tabletemplate?: string;
	tabledirection?: string;
	tablecellalign?: string;
	tablecellincompalign?: string;
}

interface Track {
	value: number;
	unit: 'px' | '%' | '*';
}

export function isFluidType(raw?: string): raw is FluidType {
	return raw === 'horizontal' || raw === 'vertical' || raw === 'table';
}

const lengthPattern = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(px|%)?$/;

function length(raw?: string, extent?: number): number | undefined {
	const match = raw?.trim().match(lengthPattern);
	if (!match || !Number.isFinite(Number(match[1])) || (match[2] === '%' && extent === undefined)) {
		return;
	}
	return match[2] === '%' ? Number(match[1]) / 100 * (extent ?? 0) : Number(match[1]);
}

export function parseSpacing(raw?: string): { top: number; right: number; bottom: number; left: number } {
	const values = raw?.trim().split(/\s+/).map(token => length(token)) ?? [];
	const [top = 0, right = top, bottom = top, left = right] =
		values.length <= 4 && values.every(value => value !== undefined) ? values : [];
	return { top, right, bottom, left };
}

export function parseTableTemplate(raw?: string): { rows: Track[]; cols: Track[] } | undefined {
	const parts = raw?.split('/');
	if (parts?.length !== 2) {
		return;
	}
	const tracks = parts.map(part => part.trim().split(' ').map(token => {
		const match = /^(\d+(?:\.\d*)?|\.\d+)(px|%|\*)$/.exec(token);
		if (token === '*') {
			return { value: 1, unit: '*' } as const;
		}
		if (match && Number.isFinite(Number(match[1]))) {
			return { value: Number(match[1]), unit: match[2] } as Track;
		}
	}));
	const [rows, cols] = tracks;
	if (rows.every(row => row !== undefined) && cols.every(col => col !== undefined)) {
		return { rows, cols };
	}
}

export function parseTableCellArea(raw?: string): { rowStart: number; rowEnd: number; colStart: number; colEnd: number } | undefined {
	const parts = raw?.split('/');
	if (parts?.length !== 2) {
		return;
	}
	const ranges = parts.map(part => /^\s*(\d+)(?:\s+(\d+))?\s*$/.exec(part));
	const [rows, cols] = ranges;
	if (!rows || !cols) {
		return;
	}
	const [rowStart, rowEnd, colStart, colEnd] = [rows[1], rows[2] ?? rows[1], cols[1], cols[2] ?? cols[1]].map(Number);
	if (rowStart <= rowEnd && colStart <= colEnd && Number.isSafeInteger(rowEnd + 1) && Number.isSafeInteger(colEnd + 1)) {
		return { rowStart, rowEnd, colStart, colEnd };
	}
}

type Attributes = Record<string, string>;
type Dimension = 'width' | 'height';
interface Item {
	index: number;
	attrs: Attributes;
	width: number;
	height: number;
}

function size(attrs: Attributes, dimension: Dimension, extent: number, preferred: number) {
	return Math.max(0, length(attrs['min' + dimension], extent) ?? 0,
		Math.min(preferred, length(attrs['max' + dimension], extent) ?? Infinity));
}

function factor(raw: string | undefined, fallback: number) {
	const value = raw?.trim() ? Number(raw) : fallback;
	return Number.isFinite(value) ? Math.max(0, value) : fallback;
}

function alignment(mode: string | undefined, free: number, count = 0): [offset: number, gap: number] {
	const available = Math.max(0, free);
	switch (mode) {
		case 'center': return [free / 2, 0];
		case 'end': return [free, 0];
		case 'spacebetween': return [0, count > 1 ? available / (count - 1) : 0];
		case 'spacearound': return count ? [available / count / 2, available / count] : [0, 0];
		case 'spaceevenly': return count ? [available / (count + 1), available / (count + 1)] : [0, 0];
		default: return [0, 0];
	}
}

function flexSizes(line: Item[], dimension: Dimension, extent: number, remaining: number) {
	const sizes = line.map(item => item[dimension]);
	const grow = remaining > 0;
	let active = line.map((item, index) => ({
		item, index,
		// Nexacro leaves shrink unset in the SDK metadata. QuickView uses the flex default of 1.
		weight: grow ? factor(item.attrs.flexgrow, 0) : factor(item.attrs.flexshrink, 1) * sizes[index],
	})).filter(entry => entry.weight > 0);
	while (active.length && Math.abs(remaining) > 1e-9) {
		const total = active.reduce((sum, entry) => sum + entry.weight, 0);
		let used = 0;
		const next = active.filter(({ item, index, weight }) => {
			const before = sizes[index];
			const preferred = before + remaining * (weight / total);
			sizes[index] = size(item.attrs, dimension, extent, preferred);
			used += sizes[index] - before;
			return sizes[index] === preferred;
		});
		if (next.length === active.length) {
			break;
		}
		remaining -= used;
		active = next;
	}
	return sizes;
}

function occupiedSize(sizes: number[], gap: number) {
	return sizes.reduce((sum, value) => sum + value, 0) + Math.max(0, sizes.length - 1) * gap;
}

type PlaceRect = (item: Item, x: number, y: number, width: number, height: number) => void;
type Gaps = { horizontal: number; vertical: number };

function flexRects(items: Item[], width: number, height: number, gaps: Gaps, attrs: FluidContainerAttrs, place: PlaceRect) {
	const horizontal = attrs.type === 'horizontal';
	const [main, cross, innerMain, innerCross, mainGap, crossGap] = horizontal
		? ['width', 'height', width, height, gaps.horizontal, gaps.vertical] as const
		: ['height', 'width', height, width, gaps.vertical, gaps.horizontal] as const;
	const wrap = attrs.flexwrap === 'wrap';
	const lines: Item[][] = [[]];
	let lineMain = 0;
	for (const item of items) {
		let line = lines[lines.length - 1];
		if (wrap && line.length && lineMain + mainGap + item[main] > innerMain) {
			line = [];
			lines.push(line);
			lineMain = 0;
		}
		lineMain += item[main] + (line.length ? mainGap : 0);
		line.push(item);
	}
	const crossSizes = lines.map(line => wrap ? line.reduce((max, item) => Math.max(max, item[cross]), 0) : innerCross);
	const [crossStart, crossExtraGap] = alignment(lines.length > 1 ? attrs.flexcrossaxiswrapalign : undefined,
		innerCross - occupiedSize(crossSizes, crossGap), lines.length);
	let crossOffset = crossStart;
	lines.forEach((line, index) => {
		const lineCross = crossSizes[index];
		const sizes = flexSizes(line, main, innerMain, innerMain - occupiedSize(line.map(item => item[main]), mainGap));
		const [start, extraGap] = alignment(attrs.flexmainaxisalign, innerMain - occupiedSize(sizes, mainGap), line.length);
		let mainOffset = start;
		line.forEach((item, itemIndex) => {
			const itemMain = sizes[itemIndex];
			const itemCross = item[cross];
			const offset = crossOffset + alignment(attrs.flexcrossaxisalign, lineCross - itemCross)[0];
			if (horizontal) {
				place(item, mainOffset, offset, itemMain, itemCross);
			} else {
				place(item, offset, mainOffset, itemCross, itemMain);
			}
			mainOffset += itemMain + mainGap + extraGap;
		});
		crossOffset += lineCross + crossGap + crossExtraGap;
	});
}

interface GridArea {
	mainStart: number;
	mainEnd: number;
	crossStart: number;
	crossEnd: number;
}

// Track positions stay sparse so a large span needs no per-cell allocation.
function tableAreas(items: Item[], mainCount: number, vertical: boolean) {
	const areas = new Map<Item, GridArea>();
	const maxExplicitEnd = Number.MAX_SAFE_INTEGER - items.length - 1;
	for (const item of items) {
		const area = parseTableCellArea(item.attrs.tablecellarea);
		if (area && area.rowEnd <= maxExplicitEnd && area.colEnd <= maxExplicitEnd) {
			const { rowStart, rowEnd, colStart, colEnd } = area;
			areas.set(item, vertical
				? { mainStart: rowStart, mainEnd: rowEnd, crossStart: colStart, crossEnd: colEnd }
				: { mainStart: colStart, mainEnd: colEnd, crossStart: rowStart, crossEnd: rowEnd });
			mainCount = Math.max(mainCount, (vertical ? rowEnd : colEnd) + 1);
		}
	}
	let main = 0;
	let cross = 0;
	for (const item of items) {
		if (areas.has(item)) {
			continue;
		}
		while (true) {
			const line = [...areas.values()].filter(area => area.crossStart <= cross && cross <= area.crossEnd);
			const fromStart = main === 0;
			let blocked: GridArea | undefined;
			while (main < mainCount && (blocked = line.find(area => area.mainStart <= main && main <= area.mainEnd))) {
				main = blocked.mainEnd + 1;
			}
			if (main < mainCount) {
				break;
			}
			main = 0;
			cross = fromStart ? line.reduce((next, area) => Math.min(next, area.crossEnd + 1), Infinity) : cross + 1;
		}
		areas.set(item, { mainStart: main, mainEnd: main, crossStart: cross, crossEnd: cross });
		main++;
	}
	return { areas, mainCount };
}

function tableTrackRange(tracks: Track[], extent: number, gap: number, count: number, mode: string | undefined) {
	const available = Math.max(0, extent - (count - 1) * gap);
	const sizes = tracks.map(({ value, unit }) => unit === 'px' ? value : unit === '%' ? available * (value / 100) : 0);
	const weight = tracks.reduce((sum, track) => sum + (track.unit === '*' ? track.value : 0), 0);
	const flexible = Math.max(0, available - occupiedSize(sizes, 0));
	const offsets = [0];
	tracks.forEach((track, index) => offsets.push(offsets[index] + (track.unit === '*' && weight
		? flexible * (track.value / weight) : sizes[index])));
	// Tracks beyond the template have no declared size. They still have a position and a gap.
	const total = offsets[offsets.length - 1];
	const [offset, extraGap] = alignment(mode, extent - total - gap * (count - 1), count);
	return (start: number, end: number): [position: number, extent: number] => {
		const before = offsets[Math.min(start, tracks.length)];
		const after = offsets[Math.min(end + 1, tracks.length)];
		return [offset + before + start * (gap + extraGap), after - before + (end - start) * (gap + extraGap)];
	};
}

const defaultTrack: Track = { value: 1, unit: '*' };

function tableRects(items: Item[], width: number, height: number, gaps: Gaps, attrs: FluidContainerAttrs, place: PlaceRect, warnings: Set<string>) {
	const template = parseTableTemplate(attrs.tabletemplate);
	if (!template && attrs.tabletemplate !== undefined) {
		warnings.add('tabletemplate 값을 해석할 수 없어 기본 행과 열을 사용합니다.');
	}
	const { rows, cols } = template ?? { rows: [defaultTrack], cols: [defaultTrack] };
	const vertical = attrs.tabledirection === 'vertical';
	const [mainTracks, crossTracks, innerMain, innerCross, mainGap, crossGap, mainKey, crossKey] = vertical
		? [rows, cols, height, width, gaps.vertical, gaps.horizontal, 'height', 'width'] as const
		: [cols, rows, width, height, gaps.horizontal, gaps.vertical, 'width', 'height'] as const;
	const { areas, mainCount } = tableAreas(items, mainTracks.length, vertical);
	let crossCount = crossTracks.length;
	for (const area of areas.values()) {
		crossCount = Math.max(crossCount, area.crossEnd + 1);
	}
	const [crossAlign, mainAlign] = attrs.tablecellalign?.trim().split(/\s+/) ?? [];
	const [crossInCell, mainInCell] = attrs.tablecellincompalign?.trim().split(/\s+/) ?? [];
	const mainRange = tableTrackRange(mainTracks, innerMain, mainGap, mainCount, mainAlign);
	const crossRange = tableTrackRange(crossTracks, innerCross, crossGap, crossCount, crossAlign);
	for (const [item, area] of areas) {
		const [mainStart, cellMain] = mainRange(area.mainStart, area.mainEnd);
		const [crossStart, cellCross] = crossRange(area.crossStart, area.crossEnd);
		const fillMain = factor(item.attrs.flexgrow, 0) > 0 || item.attrs[mainKey]?.trim() === '100%';
		const fillCross = item.attrs[crossKey]?.trim() === '100%';
		const mainSize = fillMain ? size(item.attrs, mainKey, innerMain, cellMain) : item[mainKey];
		const crossSize = fillCross ? size(item.attrs, crossKey, innerCross, cellCross) : item[crossKey];
		const main = mainStart + alignment(mainInCell, cellMain - mainSize)[0];
		const cross = crossStart + alignment(crossInCell, cellCross - crossSize)[0];
		if (vertical) {
			place(item, cross, main, crossSize, mainSize);
		} else {
			place(item, main, cross, mainSize, crossSize);
		}
	}
}

export function fluidLayoutRects(
	items: Record<string, string>[], width: number, height: number, container: FluidContainerAttrs, warnings: Set<string>,
): Rect[] {
	const spacing = parseSpacing(container.spacing);
	const innerW = Math.max(0, width - spacing.left - spacing.right);
	const innerH = Math.max(0, height - spacing.top - spacing.bottom);
	const gaps = {
		horizontal: Math.max(0, length(container.horizontalgap) ?? 0),
		vertical: Math.max(0, length(container.verticalgap) ?? 0),
	};
	const rects = items.map(() => ({ x: 0, y: 0, width: 0, height: 0 }));
	const visible = items.flatMap((attrs, index) => attrs.visible === 'false' ? [] : [{
		index, attrs,
		width: size(attrs, 'width', innerW, length(attrs.width, innerW) ?? 0),
		height: size(attrs, 'height', innerH, length(attrs.height, innerH) ?? 0),
	}]).sort((a, b) => (Number(a.attrs.layoutorder) || 0) - (Number(b.attrs.layoutorder) || 0));
	const place: PlaceRect = (item, x, y, w, h) => {
		rects[item.index] = { x: x + spacing.left, y: y + spacing.top, width: w, height: h };
	};
	if (container.type === 'table') {
		tableRects(visible, innerW, innerH, gaps, container, place, warnings);
	} else if (visible.length) {
		flexRects(visible, innerW, innerH, gaps, container, place);
	}
	return rects;
}
