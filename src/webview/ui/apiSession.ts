import { useEffect, useRef, useState } from 'react';
import {
	activeEnv, emptyRequest, resolveRequest, type ApiConfig, type ApiCookie, type ApiRequest, type ApiResponse, type SavedRequest,
} from '../../core/apiTest';
import type { TransactionDraft } from '../../core/apiDrafts';
import type { ApiToWebview } from '../../core/apiProtocol';
import { post } from '../host';
import { notify } from '../store';
import { cleanRequest, createRequestStore, type ApiEdits, type ApiLists, type ApiScope } from './apiRequestStore';

/** 지금 연 요청의 출처. draft: 화면에서 찾은 호출, saved: 화면 API, shared: 공용 API */
export type ApiSource = { kind: 'new' } | { kind: 'draft' | ApiScope; id: string };
export type RunStatus = number | 'error' | 'running';
/** sent: 보낸 요청과 환경(그대로일 때만 다시 보내기를 권한다) */
export interface ApiResult { response?: ApiResponse; error?: string; sent: string }
interface Running { key: string; name: string; sent: string; background: boolean; previous?: RunStatus }

export const sourceKey = (source: ApiSource) => source.kind === 'new' ? source.kind : source.kind + ':' + source.id;

const variables = (names: string[]) => names.map(name => `{{${name}}}`).join(', ');

/** 목록 추가 이름: [GET] 요청1, [POST] 요청2 … 중간을 지웠으면 빈 번호부터 */
function nextSavedName(method: string, existing: readonly SavedRequest[]) {
	let n = 1;
	while (existing.some(({ name }) => new RegExp(`^\\[[^\\]]+\\]\\s*요청${n}$`).test(name))) { n++; }
	return `[${method}] 요청${n}`;
}

let requestSequence = 0;

/** API 탭의 상태: 목록·초안·환경·쿠키와 전송. 화면은 모두 여기 값에서 만들어 목록과 전송 대상이 어긋나지 않는다 */
export function useApiSession(drafts: TransactionDraft[]) {
	const [config, setConfig] = useState<ApiConfig>();
	const [cookies, setCookies] = useState<ApiCookie[]>([]);
	const [lists, setLists] = useState<ApiLists>({ saved: [], shared: [] });
	const [edits, setEdits] = useState<ApiEdits>({});
	const [store] = useState(() => createRequestStore(setLists, setEdits));
	const [ready, setReady] = useState(false);
	const [opened, setOpened] = useState<ApiSource>();
	/** 요청을 새로 열 때마다 바뀐다(본문·탭 선택을 처음으로) */
	const [epoch, setEpoch] = useState(0);
	const [status, setStatus] = useState<Record<string, RunStatus>>({});
	const [sending, setSending] = useState(false);
	const [cancelled, setCancelled] = useState(false);
	const [result, setResult] = useState<ApiResult>();
	const running = useRef(new Map<number, Running>());
	const foreground = useRef<number>(undefined);

	const first: ApiSource = drafts.length ? { kind: 'draft', id: drafts[0].id }
		: lists.saved.length ? { kind: 'saved', id: lists.saved[0].id } : { kind: 'new' };
	const requested = opened ?? first;
	const draft = requested.kind === 'draft' ? drafts.find(item => item.id === requested.id) : undefined;
	const saved = requested.kind === 'saved' || requested.kind === 'shared' ? lists[requested.kind].find(item => item.id === requested.id) : undefined;
	const source: ApiSource = draft || saved ? requested : { kind: 'new' };
	const key = sourceKey(source);
	const draftRequest = (item: TransactionDraft) => Object.hasOwn(edits, item.id) ? edits[item.id] : item.request;
	const req = draft ? draftRequest(draft) : saved;
	const title = draft?.id ?? saved?.name ?? '';
	const env = activeEnv(config);

	useEffect(() => {
		const runs = running.current;
		const receive = ({ data: msg }: MessageEvent<ApiToWebview | undefined>) => {
			switch (msg?.type) {
				case 'apiConfig': setConfig(msg.config); break;
				case 'apiCookies': setCookies(msg.cookies); break;
				case 'apiRequests': store.receiveList('saved', msg.requests); break;
				case 'apiShared': store.receiveList('shared', msg.requests); break;
				case 'apiEdits': store.receiveEdits(msg.edits); setReady(true); break;
				case 'apiResponse': {
					const run = runs.get(msg.id);
					if (!run) { break; }
					runs.delete(msg.id);
					const { response, error } = msg;
					setStatus(old => ({ ...old, [run.key]: response?.status ?? 'error' }));
					if (run.background) {
						const received = response?.setCookies.length ? ` · 쿠키 ${response.setCookies.length}개 받음` : '';
						notify(`${run.name}: ${response ? `${response.status} ${response.statusText}${received}` : error ?? '요청에 실패했습니다.'}`, !response);
					} else if (foreground.current === msg.id) {
						foreground.current = undefined;
						setSending(false);
						setResult({ response, error, sent: run.sent });
					}
					break;
				}
			}
		};
		window.addEventListener('message', receive);
		post({ type: 'apiLoad' });
		return () => {
			window.removeEventListener('message', receive);
			for (const id of runs.keys()) { post({ type: 'apiCancel', id }); }
			runs.clear();
			foreground.current = undefined;
			store.flush();
		};
	}, [store]);

	function cancel() {
		const id = foreground.current;
		if (id === undefined) { return; }
		const run = running.current.get(id);
		running.current.delete(id);
		foreground.current = undefined;
		post({ type: 'apiCancel', id });
		setSending(false);
		setCancelled(true);
		if (run) {
			setStatus(({ [run.key]: _current, ...rest }) => run.previous === undefined ? rest : { ...rest, [run.key]: run.previous });
		}
	}

	function open(target: ApiSource) {
		cancel();
		setCancelled(false);
		setOpened(target);
		setEpoch(old => old + 1);
		setResult(undefined);
	}

	function send(target: ApiSource, request: ApiRequest, name: string, background = false) {
		const targetKey = sourceKey(target);
		if ((!background && foreground.current !== undefined) || [...running.current.values()].some(run => run.key === targetKey)) { return; }
		const { missing } = resolveRequest(request, env);
		const problem = !config ? '환경 설정을 불러오는 중입니다.'
			: !request.url.trim() ? '요청 URL을 입력해 주세요.'
				: missing.length ? `환경에 없는 변수 ${variables(missing)}` : undefined;
		if (problem) { notify(`${name}: ${problem}`, true); return; }
		const id = ++requestSequence;
		running.current.set(id, {
			key: targetKey, name, background, sent: JSON.stringify([targetKey, request, env]),
			previous: status[targetKey] === 'running' ? undefined : status[targetKey],
		});
		setStatus(old => ({ ...old, [targetKey]: 'running' }));
		if (!background) {
			foreground.current = id;
			setSending(true);
			setCancelled(false);
			setResult(undefined);
		}
		post({ type: 'apiSend', id, request });
	}

	/** 고친 요청을 목록에 바로 반영하고 돌려준다 */
	function update(part: Partial<ApiRequest>) {
		if (!req) { return undefined; }
		const next = cleanRequest({ ...req, ...part });
		if (draft) {
			store.saveEdit(draft.id, JSON.stringify(next) === JSON.stringify(cleanRequest(draft.request)) ? undefined : next);
		} else if (source.kind === 'saved' || source.kind === 'shared') { store.updateItem(source.kind, source.id, next); }
		return next;
	}

	function saveConfig(next: ApiConfig) {
		setConfig(next);
		post({ type: 'apiSaveConfig', config: next });
	}

	return {
		config, env, cookies, drafts, lists, edits, ready, source, key, epoch, draft, req, title, status, sending, cancelled, result,
		draftRequest, cancel, open, send, update, saveConfig,
		/** 목록 끝에 넣고 연다. 넣은 요청의 id를 돌려준다 */
		add(scope: ApiScope, request = emptyRequest(), name = nextSavedName(request.method, store.list(scope))) {
			const id = crypto.randomUUID();
			store.saveList(scope, [...store.list(scope), { ...request, id, name }]);
			open({ kind: scope, id });
			return id;
		},
		rename(scope: ApiScope, id: string, name: string) {
			if (store.list(scope).some(item => item.id === id && item.name !== name)) {
				store.saveList(scope, store.list(scope).map(item => item.id === id ? { ...item, name } : item));
			}
		},
		remove(scope: ApiScope, id: string) {
			if (key === sourceKey({ kind: scope, id })) { open({ kind: 'new' }); }
			store.saveList(scope, store.list(scope).filter(item => item.id !== id));
		},
		reset(id: string) {
			store.saveEdit(id, undefined, true);
			if (draft?.id === id) { open({ kind: 'draft', id }); }
		},
		/** 목록의 바로 보내기. 공용은 열지 않고 보내고, 화면 요청은 열어서 응답을 보여 준다 */
		run(target: ApiSource, request: ApiRequest, name: string) {
			if (target.kind !== 'shared' && sourceKey(target) !== key) { open(target); }
			send(target, request, name, target.kind === 'shared');
		},
		saveVariable(name: string, value: string) {
			if (!config || !env) { notify('환경 변수를 먼저 선택해 주세요.', true); return; }
			const known = env.variables.some(variable => variable.key === name);
			const next = known ? env.variables.map(variable => variable.key === name ? { ...variable, value } : variable)
				: [...env.variables, { key: name, value, secret: true }];
			saveConfig({ ...config, environments: config.environments.map(item => item === env ? { ...item, variables: next } : item) });
			notify(`${env.name} 환경의 {{${name}}} 변수에 저장했습니다.`);
		},
	};
}
