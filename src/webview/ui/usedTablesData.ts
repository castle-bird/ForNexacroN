// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesPane.tsx).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToWebview } from '../../core/protocol';
import type { UsedTables } from '../../core/tables';
import type { TablesToWebview } from '../../core/tablesProtocol';
import { post } from '../host';

export type Edit = (next: UsedTables | ((current: UsedTables) => UsedTables)) => void;
type Status = Omit<TablesToWebview, 'type' | 'data' | 'external'>;
const SAVE_DELAY = 400;
/** 되돌리기 칸 수 */
const HISTORY = 200;

/**
 * 확장과 주고받기: 처음에 읽고(저장 폴더를 안 골랐으면 status.folder 없음), change는 바로 그리고 잠깐 모았다가 저장. 닫힐 때 남은 것 저장.
 * 그림 편집은 이 웹뷰 안에서만 되돌린다(VS Code Undo는 화면 .xfdl 것). 확장이 새로 읽어 보내면 기록을 비운다.
 * 바깥에서 JSON을 고쳐 다시 읽은 것(external)은 그대로 그리고, 반영 전 그림으로 되돌릴 수 있다(되돌리면 그 그림을 저장)
 */
export function useUsedTables() {
	const [status, setStatus] = useState<Status>();
	const [data, setData] = useState<UsedTables>();
	const current = useRef<UsedTables>(undefined);
	const folderRef = useRef<string>(undefined);
	const past = useRef<UsedTables[]>([]);
	const future = useRef<UsedTables[]>([]);
	const timer = useRef<number>(undefined);
	const pending = useRef<{ data: UsedTables; folder?: string }>(undefined);
	const flush = useCallback(() => {
		clearTimeout(timer.current);
		if (pending.current) {
			post({ type: 'saveUsedTables', ...pending.current });
			pending.current = undefined;
		}
	}, []);
	const show = useCallback((next: UsedTables) => {
		current.current = next;
		setData(next);
		pending.current = { data: next, folder: folderRef.current };
		clearTimeout(timer.current);
		timer.current = window.setTimeout(flush, SAVE_DELAY);
	}, [flush]);
	const change = useCallback<Edit>(next => {
		const before = current.current;
		if (!before) { return; }
		const after = typeof next === 'function' ? next(before) : next;
		if (after === before) { return; }
		past.current = [...past.current.slice(1 - HISTORY), before];
		future.current = [];
		show(after);
	}, [show]);
	const step = useCallback((back: boolean) => {
		const [from, to] = back ? [past, future] : [future, past];
		const next = from.current.at(-1);
		if (!next || !current.current) { return; }
		from.current = from.current.slice(0, -1);
		to.current = [...to.current, current.current];
		show(next);
	}, [show]);
	useEffect(() => {
		const on = (e: MessageEvent<ToWebview | undefined>) => {
			if (e.data?.type !== 'usedTables') { return; }
			const { folder, file, error, data: next, external } = e.data;
			const switched = folder !== folderRef.current;
			folderRef.current = folder;
			setStatus({ folder, file, error });
			if (!next) {
				if (switched) {
					clearTimeout(timer.current);
					pending.current = undefined;
				}
				return;
			}
			clearTimeout(timer.current);
			pending.current = undefined;
			// 바깥에서 고친 JSON이 이긴다: 아직 안 보낸 그림 수정이 그걸 덮지 않게 버리고, 반영 전 그림은 되돌리기로 돌아갈 수 있게 남긴다
			past.current = external && current.current ? [...past.current.slice(1 - HISTORY), current.current] : external ? past.current : [];
			future.current = [];
			current.current = next;
			setData(next);
		};
		window.addEventListener('message', on);
		post({ type: 'loadUsedTables' });
		return () => {
			window.removeEventListener('message', on);
			flush();
		};
	}, [flush]);
	return { status, data, folderRef, change, undo: () => step(true), redo: () => step(false), canUndo: past.current.length > 0, canRedo: future.current.length > 0 };
}
