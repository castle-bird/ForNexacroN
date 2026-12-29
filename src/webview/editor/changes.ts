// From ForWebsquare5 2d25d28 (src/webview/editor/changes.ts).
// Git 변경 표시: 기준 내용(스테이지)과 지금 내용을 줄 단위로 비교해 줄 번호 옆 막대(추가·수정·삭제)와 오른쪽 끝 띠(파일 전체 위치)로 보여 준다.
// 변경 막대를 클릭하면 VS Code Peek Diff 스타일의 인라인 비교 창(이전/다음 변경 이동·청크 되돌리기·닫기)을 연다
import { RangeSetBuilder, Text, type Extension, type EditorState } from '@codemirror/state';
import { EditorView, GutterMarker, gutter, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { changes, refresh, setBase, type Kind, type Range } from './changeModel';
import { closeDiffOnEsc, peekField, togglePeekAtLine } from './peekDiff';

/** 입력이 멈추고 이 시간 뒤에 다시 비교한다(긴 파일에서 입력마다 전체를 비교하면 느리다) */
const SETTLE_MS = 200;

const settle = ViewPlugin.fromClass(class {
	timer: ReturnType<typeof setTimeout> | undefined;
	constructor(readonly view: EditorView) {}
	syncPeekWidth() {
		this.view.requestMeasure({
			read: v => {
				const sc = v.scrollDOM;
				const gutterW = v.dom.querySelector<HTMLElement>('.cm-gutters')?.offsetWidth ?? 0;
				const padR = parseFloat(getComputedStyle(sc).paddingRight) || 0;
				const bg = getComputedStyle(v.dom).backgroundColor;
				return { left: gutterW, width: Math.max(220, sc.clientWidth - gutterW - padR), bg };
			},
			write: ({ left, width, bg }) => {
				this.view.dom.style.setProperty('--git-peek-left', `${left}px`);
				this.view.dom.style.setProperty('--git-peek-width', `${width}px`);
				if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
					this.view.dom.style.setProperty('--git-peek-bg', bg);
				}
			},
		});
	}
	update(u: ViewUpdate) {
		const hadPeek = !!u.startState.field(peekField, false)?.peek;
		const hasPeek = !!u.state.field(peekField, false)?.peek;
		if (hasPeek && (!hadPeek || u.geometryChanged || u.transactions.some(tr => tr.reconfigured))) {
			this.syncPeekWidth();
		}
		if (u.docChanged && u.state.field(changes, false)) {
			clearTimeout(this.timer);
			if (u.transactions.some(tr => tr.isUserEvent('revert'))) {
				// 청크 되돌리기 직후에는 기다리지 않고 변경 막대·미니맵을 즉시 갱신한다
				queueMicrotask(() => this.view.dispatch({ effects: refresh.of(null) }));
			} else {
				this.timer = setTimeout(() => this.view.dispatch({ effects: refresh.of(null) }), SETTLE_MS);
			}
		}
	}
	destroy() {
		clearTimeout(this.timer);
	}
});

/** 기준 내용을 바꾸는 트랜잭션 효과. 기준이 없으면(Git 밖·추적 안 함) null로 표시를 지운다 */
export const baseEffect = (text: string | undefined) => setBase.of(text === undefined ? null : Text.of(text.split(/\r\n?|\n/)));

/** 바뀐 줄 범위(미니맵도 씀) */
export const changedRanges = (state: EditorState): Range[] => state.field(changes, false)?.ranges.filter(r => r.to <= state.doc.lines) ?? [];

/** 비교 결과가 바뀌면 다른 값(미니맵 다시 그리기 판단용) */
export const changesVersion = (state: EditorState) => state.field(changes, false);

class ChangeMarker extends GutterMarker {
	constructor(readonly kind: Kind) {
		super();
	}
	eq(other: GutterMarker) {
		return other instanceof ChangeMarker && other.kind === this.kind;
	}
	toDOM() {
		return Object.assign(document.createElement('div'), {
			className: `cm-change cm-change-${this.kind}`,
			title: '클릭하여 Git 변경 비교 · 되돌리기',
		});
	}
}
const MARKERS = { added: new ChangeMarker('added'), modified: new ChangeMarker('modified'), deleted: new ChangeMarker('deleted') };

const changeGutter = gutter({
	class: 'cm-changes-gutter',
	markers: view => {
		const builder = new RangeSetBuilder<GutterMarker>();
		let last = 0;
		for (const { from, to, kind } of changedRanges(view.state)) {
			// 한 줄에 표시 하나(삭제 바로 아래 줄이 바뀐 줄이면 앞의 것)
			for (let line = Math.max(from, last + 1); line <= to; line++) {
				const pos = view.state.doc.line(line).from;
				builder.add(pos, pos, MARKERS[kind]);
				last = line;
			}
		}
		return builder.finish();
	},
	domEventHandlers: {
		mousedown(view, line, event) {
			if ((event as MouseEvent).button !== 0) { return false; }
			const lineNo = view.state.doc.lineAt(line.from).number;
			if (!changedRanges(view.state).some(r => lineNo >= r.from && lineNo <= r.to)) { return false; }
			event.preventDefault();
			togglePeekAtLine(view, lineNo);
			// 기본 동작을 막아 포커스가 옮겨지지 않으므로 직접 옮긴다: 다른 칸(JS API 검색 등)에 있던 포커스로는 Esc 닫기가 안 된다
			view.focus();
			return true;
		},
	},
});

/** 오른쪽 끝 띠: 스크롤바 위에 파일 전체에서의 변경 위치(VS Code 개요 눈금자처럼). 클릭은 그대로 스크롤바로 간다 */
const overviewRuler = ViewPlugin.fromClass(class {
	readonly dom: HTMLElement;
	constructor(view: EditorView) {
		this.dom = view.dom.appendChild(Object.assign(document.createElement('div'), { className: 'cm-change-ruler' }));
		this.draw(view);
	}
	update(u: ViewUpdate) {
		if (u.docChanged || u.geometryChanged || u.startState.field(changes, false) !== u.state.field(changes, false)) {
			this.draw(u.view);
		}
	}
	draw(view: EditorView) {
		// 레이아웃은 측정 단계에서 읽고 쓰기 단계에서 그린다(CodeMirror 규칙)
		view.requestMeasure({
			read: v => {
				// 띠 전체 = 스크롤 영역 전체. 내용이 편집기보다 짧으면 편집기 높이(줄 위치와 띠 위치가 맞게).
				// 줄 위치는 문서 기준이라 첫 줄 위 여백(padding 등)만큼 더한다
				const offset = v.documentTop - v.dom.getBoundingClientRect().top + v.scrollDOM.scrollTop;
				const height = Math.max(v.contentHeight, v.scrollDOM.clientHeight), doc = v.state.doc;
				return changedRanges(v.state).map(({ from, to, kind }) => {
					const top = offset + v.lineBlockAt(doc.line(from).from).top, bottom = offset + v.lineBlockAt(doc.line(to).from).bottom;
					return { kind, top: top / height * 100, height: (bottom - top) / height * 100 };
				});
			},
			write: marks => this.dom.replaceChildren(...marks.map(m => {
				const mark = document.createElement('div');
				mark.className = `cm-change-mark cm-change-${m.kind}`;
				mark.style.top = `${m.top}%`;
				if (m.kind !== 'deleted') {
					mark.style.height = `${m.height}%`;
				}
				return mark;
			})),
		});
	}
	destroy() {
		this.dom.remove();
	}
});

export const gitChanges: Extension = [changes, peekField, settle, changeGutter, overviewRuler, closeDiffOnEsc];
