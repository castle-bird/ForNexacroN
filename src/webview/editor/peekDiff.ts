// From ForWebsquare5 2d25d28 (src/webview/editor/changes.ts).
import { presentableDiff } from '@codemirror/merge';
import { StateEffect, StateField, type Text, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view';
import { changes, DIFF, refresh, setBase, sliceLines, type Hunk, type Kind } from './changeModel';
import { collectSyntax, renderDiffLines, type SpanRange } from './diffLines';

const MAX_WORD_DIFF_LEN = 20000;
const KIND_LABEL: Record<Kind, string> = { modified: '수정', added: '추가', deleted: '삭제' };
const setPeek = StateEffect.define<number | null>();

/** 이 청크의 Peek 위젯을 끼워 넣을 문서 위치와 방향(수정·추가·파일 끝 삭제는 아래, 중간 삭제는 삭제된 자리 위) */
function hunkWidgetAnchor(doc: Text, hunk: Hunk): { pos: number; side: -1 | 1 } {
	if (hunk.b0 < hunk.b1) {
		return { pos: doc.line(Math.min(hunk.to, doc.lines)).to, side: 1 };
	}
	if (hunk.b0 < doc.lines) {
		return { pos: doc.line(hunk.b0 + 1).from, side: -1 };
	}
	return { pos: doc.line(doc.lines).to, side: 1 };
}

/** 이 청크를 Git 기준 내용으로 되돌린다 */
function revertHunk(view: EditorView, base: Text, hunk: Hunk): void {
	if (view.state.readOnly) { return; }
	const { doc } = view.state;
	const { a0, a1, b0, b1 } = hunk;
	let from: number, to: number, insert: string;
	if (a0 < a1 && b0 < b1) {
		from = doc.line(b0 + 1).from;
		to = doc.line(b1).to;
		insert = sliceLines(base, a0, a1);
	} else if (a0 === a1 && b0 < b1) {
		if (b1 < doc.lines) {
			from = doc.line(b0 + 1).from;
			to = doc.line(b1 + 1).from;
		} else if (b0 > 0) {
			from = doc.line(b0).to;
			to = doc.line(b1).to;
		} else {
			from = 0;
			to = doc.length;
		}
		insert = '';
	} else if (a0 < a1 && b0 === b1) {
		const orig = sliceLines(base, a0, a1);
		if (b0 < doc.lines) {
			from = to = doc.line(b0 + 1).from;
			insert = `${orig}\n`;
		} else {
			from = to = doc.length;
			insert = `\n${orig}`;
		}
	} else {
		return;
	}
	view.dispatch({ changes: { from, to, insert }, userEvent: 'revert' });
}

function closePeek(view: EditorView): void {
	if (view.state.field(peekField, false)?.peek) {
		view.dispatch({ effects: setPeek.of(null) });
	}
}

function openPeekIndex(view: EditorView, index: number): void {
	const data = view.state.field(changes, false);
	if (!data || index < 0 || index >= data.ranges.length) { return; }
	const { pos } = hunkWidgetAnchor(view.state.doc, data.ranges[index]);
	view.dispatch({
		effects: [
			setPeek.of(index),
			EditorView.scrollIntoView(pos, { y: 'center' }),
		],
	});
}

export function togglePeekAtLine(view: EditorView, lineNo: number): void {
	const data = view.state.field(changes, false);
	if (!data) { return; }
	const index = data.ranges.findIndex(r => lineNo >= r.from && lineNo <= r.to);
	if (index < 0) { return; }
	const current = view.state.field(peekField, false)?.peek;
	if (current && current.index === index) {
		closePeek(view);
		return;
	}
	openPeekIndex(view, index);
}

class PeekWidget extends WidgetType {
	constructor(
		readonly base: Text,
		readonly hunk: Hunk,
		readonly index: number,
		readonly total: number,
		readonly oldText: string,
		readonly newText: string,
		readonly docOffset: number,
		readonly readOnly: boolean,
		readonly rev: number,
	) {
		super();
	}

	eq(other: WidgetType): boolean {
		return other instanceof PeekWidget
			&& other.index === this.index
			&& other.total === this.total
			&& other.hunk.kind === this.hunk.kind
			&& other.hunk.a0 === this.hunk.a0
			&& other.hunk.a1 === this.hunk.a1
			&& other.hunk.b0 === this.hunk.b0
			&& other.hunk.b1 === this.hunk.b1
			&& other.oldText === this.oldText
			&& other.newText === this.newText
			&& other.readOnly === this.readOnly
			&& other.rev === this.rev;
	}

	toDOM(view: EditorView): HTMLElement {
		const { hunk, index, total, oldText, newText, readOnly } = this;
		const root = document.createElement('div');
		root.className = `cm-git-peek cm-git-peek-${hunk.kind}`;
		root.setAttribute('role', 'region');
		root.setAttribute('aria-label', 'Git 변경 비교');
		root.tabIndex = -1;
		root.addEventListener('keydown', e => {
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				closePeek(view);
				view.focus();
			}
		});

		// VS Code Peek View 스타일 헤더 바
		const head = document.createElement('div');
		head.className = 'cm-git-peek-head';
		const title = document.createElement('div');
		title.className = 'cm-git-peek-title';
		const kindEl = document.createElement('span');
		kindEl.className = 'cm-git-peek-kind';
		kindEl.textContent = KIND_LABEL[hunk.kind];
		const countEl = document.createElement('span');
		countEl.className = 'cm-git-peek-count';
		countEl.textContent = `${index + 1} / ${total}`;
		title.append(kindEl, countEl);

		const delCount = hunk.a1 - hunk.a0;
		const addCount = hunk.b1 - hunk.b0;
		if (delCount > 0 || addCount > 0) {
			const stats = document.createElement('span');
			stats.className = 'cm-git-peek-stats';
			if (delCount > 0) {
				const d = document.createElement('span');
				d.className = 'cm-git-peek-stat-del';
				d.textContent = `-${delCount}`;
				stats.appendChild(d);
			}
			if (addCount > 0) {
				const a = document.createElement('span');
				a.className = 'cm-git-peek-stat-add';
				a.textContent = `+${addCount}`;
				stats.appendChild(a);
			}
			title.appendChild(stats);
		}

		const actions = document.createElement('div');
		actions.className = 'cm-git-peek-actions';
		const makeBtn = (name: string, icon: string, label: string, disabled: boolean, onClick: () => void, extraCls = '') => {
			const btn = document.createElement('button');
			btn.type = 'button';
			btn.name = name;
			btn.className = extraCls ? `cm-git-peek-btn ${extraCls}` : 'cm-git-peek-btn';
			btn.title = label;
			btn.setAttribute('aria-label', label);
			btn.disabled = disabled;
			const ic = document.createElement('span');
			ic.className = `codicon codicon-${icon}`;
			ic.setAttribute('aria-hidden', 'true');
			btn.appendChild(ic);
			btn.addEventListener('mousedown', e => e.preventDefault());
			btn.addEventListener('click', e => {
				e.preventDefault();
				e.stopPropagation();
				if (!btn.disabled) { onClick(); }
			});
			return btn;
		};

		const multi = total > 1;
		actions.append(
			makeBtn('prev', 'arrow-up', '이전 변경 사항', !multi, () => openPeekIndex(view, (index - 1 + total) % total)),
			makeBtn('next', 'arrow-down', '다음 변경 사항', !multi, () => openPeekIndex(view, (index + 1) % total)),
			Object.assign(document.createElement('span'), { className: 'cm-git-peek-divider' }),
			makeBtn('revert', 'discard', '이 변경 사항을 Git 기준으로 되돌립니다', readOnly, () => {
				view.dispatch({ effects: refresh.of(null) });
				const latest = view.state.field(changes, false);
				const active = view.state.field(peekField, false)?.peek;
				const currentHunk = latest && active ? latest.ranges[active.index] : undefined;
				if (latest && currentHunk) {
					revertHunk(view, latest.base, currentHunk);
					view.focus();
				}
			}, 'cm-git-peek-revert'),
			makeBtn('close', 'close', '닫기 (Esc)', false, () => { closePeek(view); view.focus(); }, 'cm-git-peek-close'),
		);
		head.append(title, actions);

		// 인라인 Diff 본문(삭제된 원본 줄 + 현재 변경 줄, 낱말 단위 차이·문법 강조 포함)
		const body = document.createElement('div');
		body.className = 'cm-git-peek-body';
		const lines = document.createElement('div');
		lines.className = 'cm-git-peek-lines';
		const lnDigits = Math.max(2, String(Math.max(hunk.a1, hunk.b1)).length);
		lines.style.setProperty('--ln-ch', `${lnDigits}ch`);

		let delWords: SpanRange[] = [];
		let addWords: SpanRange[] = [];
		if (hunk.a0 < hunk.a1 && hunk.b0 < hunk.b1 && oldText.length + newText.length <= MAX_WORD_DIFF_LEN) {
			const wd = presentableDiff(oldText, newText, DIFF);
			delWords = wd.filter(c => c.fromA < c.toA).map(c => [c.fromA, c.toA] as const);
			addWords = wd.filter(c => c.fromB < c.toB).map(c => [c.fromB, c.toB] as const);
		}
		if (hunk.a0 < hunk.a1) {
			renderDiffLines(lines, 'del', oldText, hunk.a0 + 1, collectSyntax(view.state, oldText), delWords);
		}
		if (hunk.b0 < hunk.b1) {
			renderDiffLines(lines, 'add', newText, hunk.b0 + 1, collectSyntax(view.state, newText, this.docOffset), addWords);
		}

		body.appendChild(lines);
		root.append(head, body);
		return root;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

type PeekCursor = { index: number; anchor: number; rev: number };
type PeekFieldState = { peek: PeekCursor | null; deco: DecorationSet };

function buildPeekDeco(state: EditorState, peek: PeekCursor | null): DecorationSet {
	if (!peek) { return Decoration.none; }
	const data = state.field(changes, false);
	const hunk = data?.ranges[peek.index];
	if (!data || !hunk) { return Decoration.none; }
	const { doc } = state;
	// 입력 직후 아직 refresh 전이라 이전 줄 범위가 문서 끝을 넘기면 잠시 그리지 않는다
	if (hunk.b1 > doc.lines || hunk.b0 > doc.lines) { return Decoration.none; }
	const { pos, side } = hunkWidgetAnchor(doc, hunk);
	const oldText = sliceLines(data.base, hunk.a0, hunk.a1);
	const newText = sliceLines(doc, hunk.b0, hunk.b1);
	const docOffset = hunk.b0 < hunk.b1 ? doc.line(hunk.b0 + 1).from : 0;
	const widget = new PeekWidget(data.base, hunk, peek.index, data.ranges.length, oldText, newText, docOffset, state.readOnly, peek.rev);
	return Decoration.set([Decoration.widget({ widget, block: true, side }).range(pos)]);
}

export const peekField = StateField.define<PeekFieldState>({
	create: () => ({ peek: null, deco: Decoration.none }),
	update(value, tr) {
		let peek = value.peek;
		let dirty = false;
		const data = tr.state.field(changes, false);

		for (const e of tr.effects) {
			if (e.is(setPeek)) {
				dirty = true;
				if (e.value === null || !data || e.value < 0 || e.value >= data.ranges.length) {
					peek = null;
				} else {
					const { pos } = hunkWidgetAnchor(tr.state.doc, data.ranges[e.value]);
					peek = { index: e.value, anchor: pos, rev: (peek?.rev ?? 0) + 1 };
				}
			}
		}

		if (!dirty && peek) {
			if (tr.isUserEvent('revert')) {
				peek = null;
				dirty = true;
			} else if (tr.effects.some(e => e.is(setBase) || e.is(refresh))) {
				dirty = true;
				if (!data || data.ranges.length === 0) {
					peek = null;
				} else {
					const mapped = Math.min(tr.changes.mapPos(peek.anchor), tr.state.doc.length);
					const lineNo = tr.state.doc.lineAt(mapped).number;
					const idx = data.ranges.findIndex(r => lineNo >= r.from && lineNo <= r.to);
					if (idx < 0) {
						peek = null;
					} else {
						const { pos } = hunkWidgetAnchor(tr.state.doc, data.ranges[idx]);
						peek = { index: idx, anchor: pos, rev: peek.rev + 1 };
					}
				}
			} else if (tr.docChanged) {
				peek = { ...peek, anchor: tr.changes.mapPos(peek.anchor) };
				dirty = true;
			} else if (tr.reconfigured) {
				peek = { ...peek, rev: peek.rev + 1 };
				dirty = true;
			}
		}

		if (!dirty) { return value; }
		return { peek, deco: buildPeekDeco(tr.state, peek) };
	},
	provide: f => EditorView.decorations.from(f, v => v.deco),
});

export const closeDiffOnEsc = keymap.of([{
	key: 'Escape',
	run: view => {
		if (!view.state.field(peekField, false)?.peek) { return false; }
		closePeek(view);
		return true;
	},
}]);
