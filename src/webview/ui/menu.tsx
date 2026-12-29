// From ForWebsquare5 2d25d28 (src/webview/ui/menu.tsx).
import { createContext, use, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Placement } from '@floating-ui/dom';
import { pointAt, useFloating } from './floating';

const CloseMenu = createContext(() => {});

/** ↑↓·Home·End로 항목 사이를 옮긴다. 하위 메뉴가 먼저 쓴 키는 그대로 둔다 */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
	if (event.defaultPrevented || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
		return;
	}
	event.preventDefault();
	const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled), :scope > div > button:not(:disabled)')];
	const at = items.indexOf(document.activeElement as HTMLButtonElement);
	const to = { Home: 0, End: items.length - 1, ArrowDown: at + 1, ArrowUp: at < 0 ? items.length - 1 : at - 1 }[event.key]!;
	items.at(to % items.length)?.focus();
}

/**
 * 우클릭 메뉴: (x, y)에서 열고 화면 밖이면 뒤집거나 밀어 넣는다. 첫 항목에 포커스, 바깥 클릭·Esc로 닫힘.
 * anchor(버튼)가 있으면 그 요소에 붙는다(아래 공간이 없으면 버튼 위로, 버튼을 덮지 않게)
 */
export function Menu({ x = 0, y = 0, anchor, placement = 'bottom-start', onClose, children }: { x?: number; y?: number; anchor?: Element; placement?: Placement; onClose(): void; children: ReactNode }) {
	const { ref, style, placed } = useFloating<HTMLDivElement>(useMemo(() => anchor ?? pointAt(x, y), [anchor, x, y]), placement, anchor ? 2 : 0);
	const close = useRef(onClose);
	close.current = onClose;
	useEffect(() => {
		if (placed) {
			ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
		}
	}, [placed, ref]);
	useEffect(() => {
		// 캔버스는 pointerdown을 위로 보내지 않으므로 내려가는 단계에서 받는다. 메뉴를 연 버튼은 스스로 닫는다
		const outside = (e: PointerEvent) => { if (![ref.current, anchor].some(node => node?.contains(e.target as Node))) { close.current(); } };
		const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { close.current(); } };
		document.addEventListener('pointerdown', outside, true);
		document.addEventListener('keydown', escape);
		return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape); };
	}, [ref, anchor]);
	// 탭 줄처럼 크기 컨테이너인 조상이 있으면 fixed 자리가 그 안으로 잡혀 잘리므로 body에 그린다
	return createPortal(<div ref={ref} className="context-menu" role="menu" style={style} onKeyDown={moveFocus}><CloseMenu value={onClose}>{children}</CloseMenu></div>, document.body);
}

/** An entry that closes the menu and then runs. `detail` is shown beside the label. */
export function MenuItem({ label, detail, shortcut, title, disabled, action }: {
	label: string;
	detail?: string;
	shortcut?: string;
	title?: string;
	disabled?: boolean;
	action: () => unknown;
}) {
	const close = use(CloseMenu);
	return (
		<button type="button" role="menuitem" title={title} disabled={disabled} onClick={() => {
			close();
			action();
		}}>{label}{detail && <span className="menu-detail">{detail}</span>}{shortcut && <kbd>{shortcut}</kbd>}</button>
	);
}

export function MenuSeparator() {
	return <div className="menu-separator" role="separator" />;
}

/** 부모 메뉴 안에 두어 바깥 클릭·Esc 닫기를 함께 처리한다. */
export function Submenu({ label, children }: { label: string; children: ReactNode }) {
	const trigger = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const keyboard = useRef(false);
	const { ref, style, placed } = useFloating<HTMLDivElement>(open ? trigger.current ?? undefined : undefined, 'right-start');
	useEffect(() => {
		if (placed && keyboard.current) { ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(); }
	}, [placed, ref]);
	return <div onMouseEnter={() => { keyboard.current = false; setOpen(true); }} onMouseLeave={() => setOpen(false)} onKeyDown={e => {
		if (e.key === 'ArrowLeft') { e.preventDefault(); setOpen(false); trigger.current?.focus(); }
		if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
			e.preventDefault();
			const buttons = [...ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []];
			const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
			buttons[at < 0 ? (e.key === 'ArrowDown' ? 0 : buttons.length - 1) : (at + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
		}
	}}>
		<button ref={trigger} role="menuitem" aria-haspopup="menu" aria-expanded={open} onClick={() => { keyboard.current = true; setOpen(true); ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(); }}
			onKeyDown={e => { if (e.key === 'ArrowRight') { e.preventDefault(); keyboard.current = true; setOpen(true); ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(); } }}>
			{label}<span className="codicon codicon-chevron-right" aria-hidden="true" />
		</button>
		{open && <div ref={ref} className="context-menu" role="menu" aria-label={label} style={style}>{children}</div>}
	</div>;
}
