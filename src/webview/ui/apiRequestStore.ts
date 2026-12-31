import { readRequest, type ApiRequest, type SavedRequest } from '../../core/apiTest';
import { post } from '../host';

export type ApiScope = 'saved' | 'shared';
export type ApiLists = Record<ApiScope, SavedRequest[]>;
export type ApiEdits = Record<string, ApiRequest>;

const SAVE_DELAY = 400;

/** 저장하는 모양. 확장 호스트가 돌려주는 목록과 글자까지 같아야 내가 보낸 저장인지 알아본다 */
export function cleanRequest(request: ApiRequest): ApiRequest {
	const { insecure, ...rest } = readRequest(request);
	return insecure ? { ...rest, insecure } : rest;
}

/** 화면·공용 목록과 초안 수정 내용. 고치면 화면에는 바로 보이고, 확장 호스트에는 잠깐 모아 저장한다 */
export function createRequestStore(onLists: (lists: ApiLists) => void, onEdits: (edits: ApiEdits) => void) {
	let lists: ApiLists = { saved: [], shared: [] };
	let edits: ApiEdits = {};
	let editTimer: ReturnType<typeof setTimeout> | undefined;
	/** 보냈지만 확장 호스트가 아직 확인하지 않은 목록 */
	const pending: Record<ApiScope, string[]> = { saved: [], shared: [] };
	/** 아직 보내지 않은 요청 id와 저장 타이머 */
	const unsent: Partial<Record<ApiScope, { ids: Set<string>; timer: ReturnType<typeof setTimeout> }>> = {};

	function show(scope: ApiScope, requests: SavedRequest[]) {
		lists = { ...lists, [scope]: requests };
		onLists(lists);
	}
	function postList(scope: ApiScope) {
		clearTimeout(unsent[scope]?.timer);
		delete unsent[scope];
		const requests = lists[scope];
		pending[scope].push(JSON.stringify(requests));
		post(scope === 'saved' ? { type: 'apiSaveRequests', requests } : { type: 'apiSaveShared', requests });
	}
	function postEdits() {
		clearTimeout(editTimer);
		editTimer = undefined;
		post({ type: 'apiSaveEdits', edits });
	}

	return {
		list: (scope: ApiScope) => lists[scope],
		/** 추가·이름 변경·삭제는 바로 저장한다. 모으던 편집도 함께 나간다 */
		saveList(scope: ApiScope, requests: SavedRequest[]) {
			show(scope, requests.map(({ id, name, ...request }) => ({ ...cleanRequest(request), id, name })));
			postList(scope);
		},
		updateItem(scope: ApiScope, id: string, request: ApiRequest) {
			show(scope, lists[scope].map(item => item.id === id ? { ...cleanRequest(request), id, name: item.name } : item));
			const ids = unsent[scope]?.ids ?? new Set<string>();
			clearTimeout(unsent[scope]?.timer);
			unsent[scope] = { ids: ids.add(id), timer: setTimeout(() => postList(scope), SAVE_DELAY) };
		},
		receiveList(scope: ApiScope, requests: SavedRequest[]) {
			const echoed = pending[scope].indexOf(JSON.stringify(requests));
			if (echoed >= 0) {
				pending[scope].splice(0, echoed + 1);
				// 저장하는 사이 더 고쳤으면 옛 목록으로 되돌리지 않는다
				if (pending[scope].length || unsent[scope]) { return; }
			}
			// 다른 창이 고친 목록에도 아직 보내지 않은 내 편집은 남긴다
			const mine = new Map(lists[scope].filter(item => unsent[scope]?.ids.has(item.id)).map(item => [item.id, item]));
			show(scope, requests.map(item => mine.get(item.id) ?? item));
		},
		receiveEdits(next: ApiEdits) {
			edits = next;
			onEdits(edits);
		},
		/** request가 없으면 화면에서 읽은 초안으로 되돌린다 */
		saveEdit(id: string, request?: ApiRequest, immediate = false) {
			if (!request && !Object.hasOwn(edits, id)) { return; }
			const { [id]: _previous, ...rest } = edits;
			edits = request ? { ...rest, [id]: request } : rest;
			onEdits(edits);
			clearTimeout(editTimer);
			if (immediate) { postEdits(); } else { editTimer = setTimeout(postEdits, SAVE_DELAY); }
		},
		/** 닫을 때 모으던 편집을 보낸다 */
		flush() {
			if (editTimer !== undefined) { postEdits(); }
			for (const scope of ['saved', 'shared'] as const) { if (unsent[scope]) { postList(scope); } }
		},
	};
}
