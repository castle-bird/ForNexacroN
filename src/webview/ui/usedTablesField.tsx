// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesNodes.tsx).
// ERD 박스·선 안에서 바로 고치는 칸
import { createContext, useContext, useEffect, useRef, useState, type Dispatch, type KeyboardEvent, type MouseEvent, type RefObject, type SetStateAction } from 'react';
import { clsx } from 'clsx';
import { ComboInput } from './combo';
import type { Edit } from './usedTablesData';
import type { MenuEntry } from './usedTablesMenu';

/** 노드·선 안의 편집칸이 함께 쓰는 것: 지금 편집 중인 칸(key), 데이터 고치기, 우클릭 메뉴 열기 */
export const DiagramContext = createContext<{ editing?: string; setEditing: Dispatch<SetStateAction<string | undefined>>; edit: Edit; openMenu(e: MouseEvent, items: MenuEntry[]): void }>(null!);
export const useDiagram = () => useContext(DiagramContext);

/** el이 든 박스가 골라져 있고, 골라진 박스가 그것 하나뿐 */
function onlySelected(el: Element) {
	const node = el.closest('.react-flow__node');
	return !!node?.classList.contains('selected') && node.parentElement?.querySelectorAll(':scope > .react-flow__node.selected').length === 1;
}

interface FieldProps {
	k: string;
	value: string;
	placeholder: string;
	className?: string;
	/** 이 박스의 칸 순서(Tab 이동) */
	fields?: string[];
	onCommit(value: string): void;
	/** 마지막 칸에서 Tab(예: 컬럼 하나 더) */
	onTabEnd?(): void;
	label: string;
	/** 있으면 입력 + 고를 값 목록 */
	options?: string[];
}

/**
 * 그림 안 글자 칸: 평소엔 글자. 더블클릭, 또는 이미 (혼자) 골라 둔 박스의 글자를 한 번 클릭하면 입력칸(VS Code 탐색기 이름 바꾸기처럼: 첫 클릭은 고르기만).
 * 누른 채 끌면 박스를 옮기고 입력칸은 안 열린다(끈 뒤의 click은 React Flow(d3-drag)가 막는다).
 * Enter·바깥 클릭은 반영하고 빠져나옴, Esc는 취소, Tab·Shift+Tab은 반영하고 같은 박스의 다음·이전 칸으로
 */
export function Field(props: FieldProps) {
	const { k, value, placeholder, className } = props;
	const { editing, setEditing } = useDiagram();
	// 누를 때 이미 이 박스만 골라져 있었는지(누르는 순간 기준: 클릭으로 막 고른 경우는 제외)
	const armed = useRef(false);
	if (editing === k) {
		return <FieldInput {...props} />;
	}
	// 공백뿐인 값은 폭이 0이 되어 다시 더블클릭할 수 없으니 빈 값처럼 자리 표시 글자
	const shown = value.trim() ? value : '';
	return <span className={clsx('field', className, !shown && 'placeholder')} data-field={k}
		onPointerDown={e => { armed.current = e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && onlySelected(e.currentTarget); }}
		onClick={() => { if (armed.current) { armed.current = false; setEditing(k); } }}
		onDoubleClick={e => { e.stopPropagation(); setEditing(k); }}>{shown || placeholder}</span>;
}

/**
 * 편집칸이 열리면 포커스. 막 추가한 박스는 React Flow가 크기를 재기 전까지 숨겨 둬서(visibility) 포커스가 안 간다 → 들어갈 때까지 몇 프레임 다시.
 * done: 이미 닫혔으면 그만, onFocus: 들어간 뒤(전체 선택·끝으로 등)
 */
function useAutoFocus<T extends HTMLElement>(ref: RefObject<T | null>, done: RefObject<boolean>, onFocus: (el: T) => void) {
	useEffect(() => {
		let tries = 0, frame = 0;
		const focus = () => {
			const el = ref.current;
			if (!el || done.current) { return; }
			el.focus();
			if (document.activeElement === el) { onFocus(el); } else if (tries++ < 20) { frame = requestAnimationFrame(focus); }
		};
		focus();
		return () => cancelAnimationFrame(frame);
		// eslint-disable-next-line react-hooks/exhaustive-deps -- 열릴 때 한 번(ref·done은 ref, onFocus는 그때의 것)
	}, []);
}

/** 넓은 글자(한글 자모·CJK·한글 음절·전각) 범위 */
const WIDE = [[0x1100, 0x11ff], [0x3000, 0x9fff], [0xac00, 0xd7af], [0xff00, 0xffef]];
/** 글자 폭: 한글 등 넓은 글자는 2칸 */
const widthOf = (s: string) => [...s].reduce((n, ch) => { const c = ch.codePointAt(0)!; return n + (WIDE.some(([a, b]) => c >= a && c <= b) ? 2 : 1); }, 0);

function FieldInput({ k, value, className, fields = [], onCommit, onTabEnd, label, placeholder, options }: FieldProps) {
	const { setEditing } = useDiagram();
	const input = useRef<HTMLInputElement>(null);
	const done = useRef(false);
	const [text, setText] = useState(value);
	useAutoFocus(input, done, el => el.select());
	const finish = (save: boolean, move?: 1 | -1) => {
		if (done.current) { return; }
		done.current = true;
		if (save && text !== value) { onCommit(text); }
		const target = move && fields[fields.indexOf(k) + move];
		if (target) { setEditing(target); } else if (move === 1 && onTabEnd) { onTabEnd(); } else { setEditing(cur => cur === k ? undefined : cur); }
	};
	const props = {
		className: clsx('field-input nodrag nopan', className), placeholder, 'aria-label': label, spellCheck: false,
		// 입력칸 폭을 글자에 맞춤
		style: { width: `calc(${Math.max(widthOf(text), widthOf(placeholder), 4) + 1}ch + 8px)` },
		onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
			if (e.nativeEvent.isComposing) { return; }
			if (e.key === 'Enter') { e.preventDefault(); finish(true); }
			else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
			else if (e.key === 'Tab') { e.preventDefault(); finish(true, e.shiftKey ? -1 : 1); }
		},
		onBlur: () => finish(true),
	};
	// 목록에서 골라도(↑↓ Enter·클릭) 입력칸에 머문다: 이어서 Tab으로 다음 칸, Enter·바깥 클릭으로 반영(직접 입력과 같게)
	return options
		? <ComboInput {...props} inputRef={input} portal value={text} options={options} onValue={setText} onPick={setText} />
		: <input ref={input} {...props} value={text} onChange={e => setText(e.target.value)} />;
}

/** 여러 줄 입력(메모·도형): Enter는 줄바꿈, Esc·Ctrl+Enter·바깥 클릭으로 반영 */
export function MemoInput({ k, value, onCommit, label = '메모' }: { k: string; value: string; onCommit(value: string): void; label?: string }) {
	const { setEditing } = useDiagram();
	const area = useRef<HTMLTextAreaElement>(null);
	const done = useRef(false);
	const [text, setText] = useState(value);
	useAutoFocus(area, done, a => a.setSelectionRange(a.value.length, a.value.length));
	const finish = () => {
		if (done.current) { return; }
		done.current = true;
		if (text !== value) { onCommit(text); }
		setEditing(cur => cur === k ? undefined : cur);
	};
	return <textarea ref={area} className="memo-input nodrag nopan nowheel" value={text} aria-label={label} spellCheck={false} onChange={e => setText(e.target.value)}
		onKeyDown={e => { if (!e.nativeEvent.isComposing && (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey)))) { e.preventDefault(); e.stopPropagation(); finish(); } }}
		onBlur={finish} />;
}
