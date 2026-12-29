// From ForWebsquare5 2d25d28 (src/webview/editor/minimap.ts).
import { foldedRanges } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

/**
 * 미니맵 줄(row, 1부터) ↔ 문서 줄. 접은 곳은 편집기처럼 첫 줄만 남기고 나머지 줄을 뺀다(VS Code처럼).
 * 그러지 않으면 접힌 곳을 지나며 스크롤할 때 그림이 접힌 줄 수만큼 툭 건너뛴다
 */
export class Rows {
	/** 숨은 문서 줄 구간(양끝 포함, 순서대로·겹치지 않게) */
	readonly hidden: [number, number][] = [];
	readonly total: number;
	constructor(state: EditorState) {
		const { doc } = state;
		foldedRanges(state).between(0, doc.length, (from, to) => {
			const a = doc.lineAt(from).number + 1, b = doc.lineAt(to).number, last = this.hidden.at(-1);
			if (b < a) { return; }
			if (last && a <= last[1] + 1) { last[1] = Math.max(last[1], b); } else { this.hidden.push([a, b]); }
		});
		this.total = doc.lines - this.hidden.reduce((sum, [a, b]) => sum + b - a + 1, 0);
	}
	/** 문서 줄 → 미니맵 줄. 숨은 줄이면 그 접기의 첫 줄 */
	row(line: number): number {
		let skipped = 0;
		for (const [a, b] of this.hidden) {
			if (line < a) { break; }
			if (line <= b) { return a - 1 - skipped; }
			skipped += b - a + 1;
		}
		return line - skipped;
	}
	/** 미니맵 줄 → 문서 줄 */
	line(row: number): number {
		let line = row;
		for (const [a, b] of this.hidden) {
			if (line < a) { break; }
			line += b - a + 1;
		}
		return line;
	}
	visible(line: number): boolean {
		return !this.hidden.some(([a, b]) => line >= a && line <= b);
	}
}
