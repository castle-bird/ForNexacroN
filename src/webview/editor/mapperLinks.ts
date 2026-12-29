// Mapper ↔ 매퍼 XML 줄 옆 이동 아이콘
import { RangeSetBuilder, StateEffect, StateField, type EditorState, type Extension, type Text } from '@codemirror/state';
import { EditorView, GutterMarker, gutter } from '@codemirror/view';
import type { MapperLinkMark } from '../../core/mapperLink';

/** 0부터 시작하는 줄·글자 → 문서 위치(문서 밖이면 끝으로 맞춘다) */
export function posAt(doc: Text, line: number, ch: number): number {
	const target = doc.line(Math.min(Math.max(line, 0) + 1, doc.lines));
	return Math.min(target.from + ch, target.to);
}

interface ResolvedMark {
	from: number;
	to: number;
	direction: 'xml' | 'java';
	targetFile: string;
	id?: string;
}

const setMapperMarks = StateEffect.define<MapperLinkMark[]>();
/** 확장이 보낸 매퍼 링크 목록을 편집기에 반영하는 효과 */
export const mapperLinksEffect = (items: MapperLinkMark[]) => setMapperMarks.of(items);

const mapperMarksField = StateField.define<ResolvedMark[]>({
	create: () => [],
	update(value, tr) {
		for (const e of tr.effects) {
			if (e.is(setMapperMarks)) {
				const doc = tr.state.doc;
				return e.value.map(m => {
					const from = posAt(doc, m.line, m.ch);
					const to = Math.min(doc.length, from + m.length);
					return { from, to, direction: m.direction, targetFile: m.targetFile, id: m.id };
				}).filter(m => m.from < m.to).sort((a, b) => a.from - b.from);
			}
		}
		if (tr.docChanged && value.length) {
			return value.map(m => ({
				...m,
				from: tr.changes.mapPos(m.from, 1),
				to: tr.changes.mapPos(m.to, -1),
			})).filter(m => m.from < m.to);
		}
		return value;
	},
});

const SVG_NS = 'http://www.w3.org/2000/svg';

/** IntelliJ 스타일 원형 배지(가운데 M) SVG DOM 생성 */
function badgeSvg(): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('viewBox', '0 0 16 16');
	svg.setAttribute('width', '14');
	svg.setAttribute('height', '14');
	svg.setAttribute('aria-hidden', 'true');
	const circle = document.createElementNS(SVG_NS, 'circle');
	circle.setAttribute('cx', '8');
	circle.setAttribute('cy', '8');
	circle.setAttribute('r', '6.5');
	circle.setAttribute('fill', 'currentColor');
	circle.setAttribute('fill-opacity', '0.18');
	circle.setAttribute('stroke', 'currentColor');
	circle.setAttribute('stroke-width', '1.25');
	const letter = document.createElementNS(SVG_NS, 'path');
	letter.setAttribute('d', 'M5.25 10.75V5.35L8 8.65l2.75-3.3v5.4');
	letter.setAttribute('fill', 'none');
	letter.setAttribute('stroke', 'currentColor');
	letter.setAttribute('stroke-width', '1.4');
	letter.setAttribute('stroke-linecap', 'round');
	letter.setAttribute('stroke-linejoin', 'round');
	svg.append(circle, letter);
	return svg;
}

const tooltipOf = (direction: 'xml' | 'java', targetFile: string, id?: string) => {
	const prefix = direction === 'xml' ? '매퍼 XML로 이동' : 'Mapper로 이동';
	return id ? `${prefix}: ${targetFile} · ${id}` : `${prefix}: ${targetFile}`;
};

class MapperGutterMarker extends GutterMarker {
	constructor(readonly direction: 'xml' | 'java', readonly targetFile: string, readonly id?: string) {
		super();
	}
	eq(other: GutterMarker) {
		return other instanceof MapperGutterMarker && other.direction === this.direction
			&& other.targetFile === this.targetFile && other.id === this.id;
	}
	toDOM() {
		const tip = tooltipOf(this.direction, this.targetFile, this.id);
		const btn = Object.assign(document.createElement('button'), {
			type: 'button',
			className: `cm-mapper-icon cm-mapper-to-${this.direction}`,
			title: tip,
		});
		btn.setAttribute('aria-label', tip);
		btn.append(badgeSvg());
		return btn;
	}
}

/** 한 줄에 여러 링크가 있으면 id가 있는 메서드·문을 우선한다 */
function lineMark(state: EditorState, lineFrom: number, lineTo: number): ResolvedMark | undefined {
	const onLine = state.field(mapperMarksField, false)?.filter(m => m.from >= lineFrom && m.from <= lineTo) ?? [];
	return onLine.find(m => m.id !== undefined) ?? onLine[0];
}

/** 줄 옆 매퍼 이동 아이콘 gutter. 링크가 없는 파일에서는 너비 0으로 숨긴다 */
export function mapperLinks(onJump: (view: EditorView, pos: number) => void): Extension {
	const hasLinks = EditorView.editorAttributes.compute([mapperMarksField], (s): Record<string, string> =>
		s.field(mapperMarksField).length ? { class: 'cm-has-mapper-links' } : {});
	const mapperGutter = gutter({
		class: 'cm-mapper-gutter',
		markers: view => {
			const builder = new RangeSetBuilder<GutterMarker>();
			const byLine = new Map<number, { pos: number; mark: ResolvedMark }>();
			for (const mark of view.state.field(mapperMarksField)) {
				const line = view.state.doc.lineAt(mark.from);
				const prev = byLine.get(line.number);
				if (!prev || (prev.mark.id === undefined && mark.id !== undefined)) {
					byLine.set(line.number, { pos: line.from, mark });
				}
			}
			for (const { pos, mark } of [...byLine.values()].sort((a, b) => a.pos - b.pos)) {
				builder.add(pos, pos, new MapperGutterMarker(mark.direction, mark.targetFile, mark.id));
			}
			return builder.finish();
		},
		domEventHandlers: {
			mousedown: (view, line, e) => {
				if ((e as MouseEvent).button !== 0 || !lineMark(view.state, line.from, line.to)) {
					return false;
				}
				e.preventDefault();
				return true;
			},
			click: (view, line, e) => {
				const mark = (e as MouseEvent).button === 0 ? lineMark(view.state, line.from, line.to) : undefined;
				if (!mark) {
					return false;
				}
				e.preventDefault();
				onJump(view, mark.from);
				return true;
			},
		},
	});
	return [mapperMarksField, hasLinks, mapperGutter];
}
