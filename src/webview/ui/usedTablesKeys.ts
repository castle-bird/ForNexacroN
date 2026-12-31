// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesDiagram.tsx).
import { useEffect, useEffectEvent, type RefObject } from 'react';
import type { XYPosition } from '@xyflow/react';
import { isModKey, keyIn } from '../keys';
import { GRID } from './diagramGeometry';
import type { DiagramEdit, Tool } from './usedTablesEdit';
import { TOOLS } from './usedTablesToolbar';

/** ERD 단축키. 처리한 키는 VS Code(화면 .xfdl 되돌리기)와 Design으로 넘기지 않는다 */
export function useDiagramKeys({ wrapper, actions, undo, redo, pick, cancel, pasteAt }: {
	wrapper: RefObject<HTMLElement | null>;
	actions: DiagramEdit;
	undo(): void;
	redo(): void;
	pick(tool: Tool): void;
	/** Esc로 풀 것이 있었으면 true */
	cancel(): boolean;
	/** 붙여넣을 자리(그림 좌표). 마우스가 그림 밖이면 없음 */
	pasteAt(): XYPosition | undefined;
}) {
	/** false를 돌려주면 처리하지 않은 키 */
	const run = (e: KeyboardEvent): boolean | void => {
		if (e.ctrlKey || e.metaKey) {
			if (isModKey(e, 'z')) { return e.shiftKey ? redo() : undo(); }
			if (isModKey(e, 'y')) { return redo(); }
			if (isModKey(e, 'c')) { return actions.copy(); }
			if (isModKey(e, 'x')) { return actions.copy() && actions.remove(actions.selectedIds()); }
			if (isModKey(e, 'v')) { return actions.paste(pasteAt()); }
			if (isModKey(e, 'd')) { return actions.duplicate(); }
			if (isModKey(e, 'a')) { return actions.select(() => true); }
			return false;
		}
		if (e.altKey) { return false; }
		const step = GRID * (e.shiftKey ? 4 : 1);
		switch (e.key) {
			case 'Delete': case 'Backspace': return actions.remove(actions.selectedIds());
			case 'F2': case 'Enter': return actions.editSelected();
			case 'Escape': return cancel();
			case 'ArrowLeft': return actions.nudge(-step, 0);
			case 'ArrowRight': return actions.nudge(step, 0);
			case 'ArrowUp': return actions.nudge(0, -step);
			case 'ArrowDown': return actions.nudge(0, step);
		}
		const tool = /^[1-8]$/.test(e.key) && TOOLS[Number(e.key) - 1];
		return tool ? pick(tool.tool) : false;
	};
	const onKey = useEffectEvent((e: KeyboardEvent) => {
		const target = e.target as Element;
		// ERD 탭은 다른 탭으로 가도 숨겨 둔 채 남는다(확대·되돌리기 기록 유지) → 숨어 있으면 단축키를 받지 않는다
		if (!wrapper.current?.getClientRects().length || !keyIn(e, '.used-tables') || target.closest('input, textarea, select')) { return; }
		// 버튼의 Enter·Space는 버튼 것
		if ((e.key === 'Enter' || e.key === ' ') && target.closest('button')) { return; }
		if (run(e) !== false) {
			e.preventDefault();
			e.stopPropagation();
		}
	});
	useEffect(() => {
		const listener = (e: KeyboardEvent) => onKey(e);
		window.addEventListener('keydown', listener, true);
		return () => window.removeEventListener('keydown', listener, true);
	}, []);
}
