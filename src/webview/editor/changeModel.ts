// From ForWebsquare5 2d25d28 (src/webview/editor/changes.ts).
import { diff } from '@codemirror/merge';
import { StateEffect, StateField, Text } from '@codemirror/state';

export type Kind = 'added' | 'modified' | 'deleted';
/** 바뀐 줄 범위(1부터, 끝 포함). 삭제는 지워진 자리 바로 아래 줄 하나 */
export type Range = { from: number; to: number; kind: Kind };
/** 변경 청크 하나: from/to는 거터·미니맵 표시 범위(1부터), a0..a1·b0..b1은 기준·현재 문서의 0-based 반열림 줄 범위 */
export type Hunk = Range & { a0: number; a1: number; b0: number; b1: number };
type ChangesData = { base: Text; ranges: Hunk[] };

// 아주 큰 파일에서 비교가 오래 걸리면 덜 정밀한 비교로 넘어간다
export const DIFF = { timeout: 300 };

/**
 * 줄 단위 비교(VS Code 줄 옆 변경 표시처럼): 내용이 같은 줄은 같은 글자로 바꿔 두 문자열을 비교한다.
 * 서로 다른 줄이 한 글자 범위(서로게이트 제외 약 6만 3천 개)를 넘으면 표시하지 않는다
 */
function lineChanges(base: Text, doc: Text): Hunk[] {
	const ids = new Map<string, number>();
	const encode = (text: Text) => {
		const out: string[] = [];
		for (const line of text.iterLines()) {
			let id = ids.get(line);
			if (id === undefined) {
				ids.set(line, id = ids.size);
			}
			out.push(String.fromCharCode(id < 0xD800 ? id : id + 0x800));
		}
		return out.join('');
	};
	const a = encode(base), b = encode(doc);
	if (ids.size > 0xFFFF - 0x800) {
		return [];
	}
	let baseLines: string[] | undefined, docLines: string[] | undefined;
	const raw = diff(a, b, DIFF);
	const out: Hunk[] = [];
	let prevA = 0, prevB = 0;
	for (let i = 0; i < raw.length; i++) {
		const c = raw[i];
		const nextA = i + 1 < raw.length ? raw[i + 1].fromA : base.lines;
		const nextB = i + 1 < raw.length ? raw[i + 1].fromB : doc.lines;
		const maxUp = Math.min(c.fromA - prevA, c.fromB - prevB);
		const maxDown = Math.min(nextA - c.toA, nextB - c.toB);
		let hunk: Hunk;
		if (c.fromB === c.toB) {
			const shift = bestShift(baseLines ??= [...base.iterLines()], c.fromA, c.toA, maxUp, maxDown);
			const a0 = c.fromA + shift, a1 = c.toA + shift, b0 = c.fromB + shift;
			const at = Math.min(b0 + 1, doc.lines);
			hunk = { from: at, to: at, kind: 'deleted', a0, a1, b0, b1: b0 };
		} else if (c.fromA === c.toA) {
			const shift = bestShift(docLines ??= [...doc.iterLines()], c.fromB, c.toB, maxUp, maxDown);
			const a0 = c.fromA + shift, b0 = c.fromB + shift, b1 = c.toB + shift;
			hunk = { from: b0 + 1, to: b1, kind: 'added', a0, a1: a0, b0, b1 };
		} else {
			hunk = { from: c.fromB + 1, to: c.toB, kind: 'modified', a0: c.fromA, a1: c.toA, b0: c.fromB, b1: c.toB };
		}
		out.push(hunk);
		prevA = hunk.a1;
		prevB = hunk.b1;
	}
	return out;
}

const indentOf = (line: string) => {
	let width = 0;
	for (const ch of line) {
		if (ch === ' ') { width++; } else if (ch === '	') { width += 4; } else { break; }
	}
	return line.trim() ? width : 0;
};

/**
 * 같은 줄이 반복되면 같은 추가·삭제를 여러 자리로 풀이할 수 있다(<row>…</row> 뒤에 <row>…</row>를 넣으면 비교 결과가 한 줄 아래로 밀리는 식).
 * 내용이 그대로인 만큼 위아래로 밀어 본 자리 중 첫·끝 줄 들여쓰기 합이 가장 작은(블록의 시작과 끝에 가까운) 자리를 고른다. 같으면 원래 자리.
 * maxUp·maxDown은 이웃 변경과 겹치지 않는 범위로 제한한다
 */
function bestShift(lines: string[], from: number, to: number, maxUp: number, maxDown: number): number {
	let up = 0, down = 0;
	while (up < maxUp && from - up > 0 && lines[from - up - 1] === lines[to - up - 1]) { up++; }
	while (down < maxDown && to + down < lines.length && lines[from + down] === lines[to + down]) { down++; }
	let best = 0, bestScore = Infinity;
	for (let k = -up; k <= down; k++) {
		const score = indentOf(lines[from + k]) + indentOf(lines[to + k - 1]);
		if (score < bestScore || (score === bestScore && Math.abs(k) < Math.abs(best))) {
			best = k;
			bestScore = score;
		}
	}
	return best;
}

/** 0-based 반열림 줄 범위 [l0, l1)의 텍스트(끝 줄바꿈 제외) */
export function sliceLines(text: Text, l0: number, l1: number): string {
	return l0 < l1 ? text.sliceString(text.line(l0 + 1).from, text.line(l1).to) : '';
}

export const setBase = StateEffect.define<Text | null>();
export const refresh = StateEffect.define<null>();

// 입력 중에는 이전 표시를 그대로 두고(줄이 바뀐 만큼 어긋날 수 있어 범위만 문서 안으로 자른다) 멈춘 뒤 refresh로 다시 계산한다
export const changes = StateField.define<ChangesData | null>({
	create: () => null,
	update(value, tr) {
		for (const e of tr.effects) {
			if (e.is(setBase)) {
				return e.value && { base: e.value, ranges: lineChanges(e.value, tr.state.doc) };
			}
			if (e.is(refresh) && value) {
				return { base: value.base, ranges: lineChanges(value.base, tr.state.doc) };
			}
		}
		return value;
	},
});

/** before를 after로 바꾸는 편집을 바뀐 곳만 잘게 나눈다. 한 번에 바꾸면 그 안에 있던 커서가 맨 앞으로 튄다 */
export const changesTo = (before: string, after: string) =>
	diff(before, after, { timeout: 300 }).map(({ fromA, toA, fromB, toB }) => ({ from: fromA, to: toA, insert: after.slice(fromB, toB) }));
