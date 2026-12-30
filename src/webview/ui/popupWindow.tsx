// From ForWebsquare5 2d25d28 (src/webview/ui/popupWindow.tsx).
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { resizeBox, resizeEdges, type Box, type ResizeEdge } from './resizeBox';
import { isUndoRedo } from '../keys';
import { capturePointer } from './pointerCapture';

let globalPopupZIndex = 100;

export function usePopupWindow(options: { initialOffset?: number; autoHeight?: boolean; maximized?: boolean; onClose?(): void } = {}) {
	const { initialOffset = 0, autoHeight = false, maximized = false, onClose } = options;
	const [box, setBox] = useState<Box>();
	const [resized, setResized] = useState(false);
	const [zIndex, setZIndex] = useState(() => ++globalPopupZIndex);
	const dialog = useRef<HTMLDialogElement>(null);
	const windowDrag = useRef<{ x: number; y: number } | undefined>(undefined);
	const resizeDrag = useRef<{ edge: ResizeEdge; startX: number; startY: number; box: Box } | undefined>(undefined);

	const bringToFront = () => {
		setZIndex(++globalPopupZIndex);
	};

	// 그리기 전에 자리를 잡는다(useEffect면 창 가운데에 한 프레임 그려졌다가 캔버스 가운데로 옮겨져 깜빡인다)
	useLayoutEffect(() => {
		const popup = dialog.current;
		if (popup && !popup.open) {
			popup.show?.();
		}
		// open 속성으로 열면 show()의 포커스 이동이 없어 ESC(onKeyDown)가 팝업을 한 번 클릭한 뒤에야 먹는다 → 열자마자 포커스
		popup?.focus();
		const canvas = document.querySelector('.canvas-frame')?.getBoundingClientRect();
		if (popup && canvas) {
			const rect = popup.getBoundingClientRect();
			const offset = (initialOffset % 8) * 24;
			// 캔버스보다 큰 팝업은 웹뷰 전체의 가운데에 놓고, 어느 쪽이든 화면 밖으로 나가지 않게 한다
			const place = (size: number, start: number, space: number, viewport: number) => {
				const middle = size > space ? (viewport - size) / 2 : start + (space - size) / 2;
				return Math.max(8, Math.min(viewport - size - 8, middle + offset));
			};
			setBox({
				x: place(rect.width, canvas.left, canvas.width, innerWidth),
				y: place(rect.height, canvas.top, canvas.height, innerHeight),
				width: rect.width,
				height: rect.height,
			});
		}
		// 처음 열 때만 배치: 다른 팝업이 닫혀 순번(initialOffset)이 바뀌어도 이 팝업이 가운데로 튀지 않게
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const titleProps = {
		onPointerDown: (e: PointerEvent<HTMLElement>) => {
			if (e.button !== 0 || !dialog.current) { return; }
			bringToFront();
			if (maximized) { return; }
			const rect = dialog.current.getBoundingClientRect();
			windowDrag.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
			capturePointer(e);
		},
		onPointerMove: (e: PointerEvent<HTMLElement>) => {
			const grab = windowDrag.current;
			if (!grab || !dialog.current) { return; }
			const { width, height } = dialog.current.getBoundingClientRect();
			// 값은 여기서 계산해 둔다: setBox 갱신 함수는 나중에 돌 수 있어서 그 사이 pointerup이 windowDrag를 비우면 터진다(앱 전체가 내려감)
			const x = Math.max(0, Math.min(innerWidth - width, e.clientX - grab.x));
			const y = Math.max(0, Math.min(innerHeight - height, e.clientY - grab.y));
			setBox(current => current && { ...current, x, y });
		},
		onPointerUp: () => windowDrag.current = undefined,
		onPointerCancel: () => windowDrag.current = undefined,
	};

	const resizeHandles = maximized ? null : resizeEdges.map(edge => (
		<div key={edge} className={`popup-resize resize-${edge}`} aria-hidden="true"
			onPointerDown={e => {
				if (e.button !== 0 || !dialog.current) { return; }
				e.preventDefault();
				setResized(true);
				bringToFront();
				const rect = dialog.current.getBoundingClientRect();
				if (autoHeight && !resized) { setBox(current => current && { ...current, width: rect.width, height: rect.height }); }
				resizeDrag.current = { edge, startX: e.clientX, startY: e.clientY, box: { x: rect.left, y: rect.top, width: rect.width, height: rect.height } };
				capturePointer(e);
			}}
			onPointerMove={e => {
				const drag = resizeDrag.current;
				if (drag) { setBox(resizeBox(drag.box, drag.edge, e.clientX - drag.startX, e.clientY - drag.startY, innerWidth, innerHeight)); }
			}}
			onPointerUp={() => resizeDrag.current = undefined} onPointerCancel={() => resizeDrag.current = undefined} />
	));

	const onDialogKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
		if (e.key === 'Escape') {
			e.stopPropagation();
			onClose?.();
		} else if (isUndoRedo(e.nativeEvent)) {
			// 입력칸의 되돌리기만: VS Code 웹뷰는 이 키를 VS Code에도 넘겨 화면 XML 문서까지 되돌린다(팝업 열린 채 문서가 바뀜)
			e.stopPropagation();
		} else if (leavesOnEnter(e)) {
			// 입력을 마쳤다는 표시로 입력칸에서 나온다(blur로 반영하는 칸도 이때 반영). 팝업에 포커스를 둬서 Esc로 닫기는 그대로
			e.preventDefault();
			e.currentTarget.focus();
		}
	};

	const style: CSSProperties | undefined = maximized
		? { inset: 'auto', left: 6, top: 6, width: 'calc(100vw - 12px)', height: 'calc(100vh - 12px)', maxWidth: 'none', maxHeight: 'none', margin: 0, zIndex }
		: box
		? { inset: 'auto', left: box.x, top: box.y, width: box.width, height: autoHeight && !resized ? 'auto' : box.height, margin: 0, zIndex }
		: { zIndex };

	const popupProps = {
		ref: dialog,
		open: true,
		tabIndex: -1,
		style,
		onPointerDownCapture: bringToFront,
		onKeyDown: onDialogKeyDown,
	};

	return { dialog, style, titleProps, resizeHandles, bringToFront, popupProps };
}

/** 글자 입력칸의 Enter(한글 조합 중·조합키·목록에서 고른 것 빼고). form 안이어도 확인(submit) 대신 입력칸에서 나온다 — 확인은 버튼으로 */
function leavesOnEnter(e: KeyboardEvent<HTMLElement>) {
	const input = e.target;
	return e.key === 'Enter' && !e.defaultPrevented && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
		&& input instanceof HTMLInputElement && !['checkbox', 'radio', 'color', 'file', 'button', 'submit'].includes(input.type);
}

/** 팝업 아래 버튼 줄: 왼쪽 children(안내·추가 버튼) · 닫기 · 확인(onApply가 없으면 form submit) */
export function PopupActions({ onClose, onApply, applyDisabled, children }: { onClose(): void; onApply?(): void; applyDisabled?: boolean; children?: ReactNode }) {
	return <div className={onApply ? 'data-editor-actions' : 'submission-actions'}>
		{children}
		<button type="button" className="btn btn-secondary" onClick={onClose}>닫기</button>
		<button type={onApply ? 'button' : 'submit'} className="btn btn-primary" disabled={applyDisabled} onClick={onApply}>확인</button>
	</div>;
}

/** `onMaximize`가 있으면 닫기 옆에 최대화 버튼이 생기고 제목줄 더블클릭으로도 바뀐다 */
export function PopupTitle({ titleProps, badge, maximized, onMaximize, onClose, children }: {
	titleProps: ReturnType<typeof usePopupWindow>['titleProps']; badge: string; maximized?: boolean; onMaximize?(): void; onClose(): void; children: ReactNode;
}) {
	const maximizeLabel = maximized ? '이전 크기로' : '최대화';
	return <div className="popup-title" {...titleProps} onDoubleClick={onMaximize}>
		<div className="popup-title-left">
			<span className="popup-badge">{badge}</span>
			{children}
		</div>
		{onMaximize && <button type="button" className={'icon popup-close codicon codicon-screen-' + (maximized ? 'normal' : 'full')} title={maximizeLabel} aria-label={maximizeLabel}
			onClick={onMaximize} onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} />}
		<button type="button" className="icon popup-close codicon codicon-close" title="닫기" aria-label="닫기" onClick={onClose} onPointerDown={e => e.stopPropagation()} />
	</div>;
}
