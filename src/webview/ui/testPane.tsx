import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activeEnv, emptyRequest, isTlsCertError, readRequest, resolveRequest, type ApiConfig, type ApiCookie, type ApiRequest, type SavedRequest } from '../../core/apiTest';
import { transactionDrafts } from '../../core/apiDrafts';
import type { ApiToExtension, ApiToWebview } from '../../core/apiProtocol';
import type { ImportedRequest } from '../../core/apiCurl';
import { extractFormDatasets } from '../../core/nexacroData';
import { extractScriptBlock } from '../../core/xfdl';
import { post } from '../host';
import { useLinkStore } from '../linkStore';
import { isUndoRedo } from '../keys';
import { currentText, notify, useEditorStore } from '../store';
import { CookieDialog, CurlDialog, EnvironmentDialog, SaveRequestDialog } from './apiDialogs';
import { ApiIcon, ApiRequestPane } from './apiRequestPane';
import { ApiResponsePane, type ApiResult } from './apiResponsePane';
import { ApiSidebar, sourceKey, urlPath, type ApiScope, type ApiSource, type RunStatus, type SavedAction } from './apiSidebar';
import { EmptyState } from './emptyState';

type Lists = Record<ApiScope, SavedRequest[]>;
type Dialog = 'environment' | 'cookies' | 'curl' | 'save';
interface Running { key: string; name: string; background: boolean; previous?: RunStatus }
let requestSequence = 0;
const newSource: ApiSource = { kind: 'new' };
const emptyLists = (): Lists => ({ saved: [], shared: [] });
const ownRequest = (records: Record<string, ApiRequest>, id: string) => Object.hasOwn(records, id) ? records[id] : undefined;

export function TestPane() {
	const formXml = useEditorStore(currentText) ?? '';
	const docScript = useEditorStore(state => state.doc?.scriptText) ?? '';
	const serviceUrls = useEditorStore(state => state.project?.serviceUrls);
	const wrappers = useLinkStore(state => state.transactionWrappers);
	const drafts = useMemo(
		() => transactionDrafts(formXml, extractScriptBlock(formXml)?.text ?? docScript, { wrappers, serviceUrls }),
		[docScript, formXml, serviceUrls, wrappers],
	);
	const datasets = useMemo(() => extractFormDatasets(formXml), [formXml]);
	const [config, setConfig] = useState<ApiConfig>();
	const [cookies, setCookies] = useState<ApiCookie[]>([]);
	const [lists, setLists] = useState<Lists>(emptyLists);
	const [edits, setEdits] = useState<Record<string, ApiRequest>>({});
	const [ready, setReady] = useState(false);
	const [opened, setOpened] = useState<ApiSource>();
	const [epoch, setEpoch] = useState(0);
	const [manual, setManual] = useState(emptyRequest);
	const [working, setWorking] = useState<Record<string, ApiRequest>>({});
	const [status, setStatus] = useState<Record<string, RunStatus>>({});
	const [sending, setSending] = useState(false);
	const [cancelled, setCancelled] = useState(false);
	const [result, setResult] = useState<ApiResult & { id: number }>();
	const [dialog, setDialog] = useState<Dialog>();
	const [sidebar, setSidebar] = useState(true);
	const urlInput = useRef<HTMLInputElement>(null);
	const running = useRef(new Map<number, Running>());
	const foreground = useRef<number>(undefined);
	const editTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const queuedEdits = useRef<Record<string, ApiRequest>>(undefined);
	const listRef = useRef<Lists>(lists);
	const pendingLists = useRef<Record<ApiScope, string[]>>({ saved: [], shared: [] });
	const pendingMoves = useRef(new Map<string, { scope: ApiScope; id: string }>());

	const first = drafts.length ? { kind: 'draft', id: drafts[0].id } as const
		: lists.saved.length ? { kind: 'saved', id: lists.saved[0].id } as const : newSource;
	const requested = opened ?? first;
	const draft = requested.kind === 'draft' ? drafts.find(item => item.id === requested.id) : undefined;
	const saved = requested.kind === 'saved' || requested.kind === 'shared' ? lists[requested.kind].find(item => item.id === requested.id) : undefined;
	const source = draft || saved ? requested : newSource;
	const key = sourceKey(source);
	const req = draft ? ownRequest(edits, draft.id) ?? draft.request : saved ? ownRequest(working, key) ?? saved : manual;
	const title = draft?.id ?? saved?.name ?? '새 요청';
	const sourceLabel = draft ? (draft.kind === 'transaction' ? 'Transaction' : 'DataObject') : saved && (source.kind === 'saved' ? '화면 API' : '공용 API');
	const env = activeEnv(config);

	const saveList = useCallback((scope: ApiScope, items: SavedRequest[]) => {
		const requests = items.map(({ id, name, ...request }) => ({ ...readRequest(request), id, name }));
		listRef.current = { ...listRef.current, [scope]: requests };
		pendingLists.current[scope].push(JSON.stringify(requests));
		setLists(listRef.current);
		const message: ApiToExtension = scope === 'saved' ? { type: 'apiSaveRequests', requests } : { type: 'apiSaveShared', requests };
		post(message);
	}, []);

	useEffect(() => {
		const runs = running.current;
		const pending = pendingLists.current;
		const moves = pendingMoves.current;
		const receive = ({ data: msg }: MessageEvent<ApiToWebview | undefined>) => {
			switch (msg?.type) {
				case 'apiConfig': setConfig(msg.config); break;
				case 'apiCookies': setCookies(msg.cookies); break;
				case 'apiRequests':
				case 'apiShared': {
					const scope = msg.type === 'apiRequests' ? 'saved' : 'shared';
					const remove = new Set<string>();
					for (const { id } of msg.requests) {
						const origin = moves.get(id);
						if (origin && origin.scope !== scope) { remove.add(origin.id); moves.delete(id); }
					}
					if (remove.size) {
						// Wait for the host to confirm the destination copy before removing its source.
						const origin = scope === 'saved' ? 'shared' : 'saved';
						const removedKeys = new Set([...remove].map(id => sourceKey({ kind: origin, id })));
						saveList(origin, listRef.current[origin].filter(item => !remove.has(item.id)));
						setWorking(old => Object.fromEntries(Object.entries(old).filter(([key]) => !removedKeys.has(key))));
					}
					const echoed = pending[scope].indexOf(JSON.stringify(msg.requests));
					if (echoed >= 0) { pending[scope].splice(0, echoed + 1); }
					if (pending[scope].length && echoed >= 0) { break; }
					listRef.current = { ...listRef.current, [scope]: msg.requests };
					setLists(listRef.current);
					break;
				}
				case 'apiEdits': setEdits(msg.edits); setReady(true); break;
				case 'apiResponse': {
					const run = runs.get(msg.id);
					if (!run) { break; }
					runs.delete(msg.id);
					setStatus(old => ({ ...old, [run.key]: msg.response?.status ?? 'error' }));
					if (run.background) {
						const response = msg.response;
						notify(run.name + ' · ' + (response ? `${response.status} ${response.statusText}` : msg.error ?? '요청에 실패했습니다.'), !response);
					} else if (foreground.current === msg.id) {
						foreground.current = undefined;
						setSending(false);
						setResult({ id: msg.id, response: msg.response, error: msg.error });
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
			moves.clear();
			pending.saved.length = pending.shared.length = 0;
			foreground.current = undefined;
			clearTimeout(editTimer.current);
			if (queuedEdits.current) { post({ type: 'apiSaveEdits', edits: queuedEdits.current }); queuedEdits.current = undefined; }
		};
	}, [saveList]);

	function saveEdits(next: Record<string, ApiRequest>, immediate = false) {
		setEdits(next);
		clearTimeout(editTimer.current);
		queuedEdits.current = next;
		const flush = () => { post({ type: 'apiSaveEdits', edits: next }); queuedEdits.current = undefined; };
		if (immediate) { flush(); } else { editTimer.current = setTimeout(flush, 300); }
	}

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
			setStatus(old => {
				const { [run.key]: _current, ...rest } = old;
				return run.previous === undefined ? rest : { ...rest, [run.key]: run.previous };
			});
		}
	}

	function open(target: ApiSource, request?: ApiRequest) {
		cancel();
		setCancelled(false);
		setOpened(target);
		setEpoch(old => old + 1);
		setResult(undefined);
		if (target.kind === 'new') { setManual(request ?? emptyRequest()); }
	}

	function send(target: ApiSource, fallback: ApiRequest, name: string, background = false) {
		const targetKey = sourceKey(target);
		if (!config || (!background && foreground.current !== undefined)
			|| [...running.current.values()].some(run => run.key === targetKey)) { return; }
		const request = ownRequest(working, targetKey) ?? fallback;
		if (!request.url.trim()) { return; }
		const { missing } = resolveRequest(request, env);
		if (missing.length) { notify(`${name} · 환경에 없는 변수: ${missing.join(', ')}`, true); return; }
		const id = ++requestSequence;
		running.current.set(id, { key: targetKey, name, background, previous: status[targetKey] === 'running' ? undefined : status[targetKey] });
		setStatus(old => ({ ...old, [targetKey]: 'running' }));
		if (!background) {
			foreground.current = id;
			setSending(true);
			setCancelled(false);
			setResult(undefined);
		}
		post({ type: 'apiSend', id, request });
	}

	function update(part: Partial<ApiRequest>) {
		const next = readRequest({ ...req, ...part });
		if (draft) {
			if (JSON.stringify(next) === JSON.stringify(readRequest(draft.request))) {
				if (!ownRequest(edits, draft.id)) { return; }
				const { [draft.id]: _previous, ...rest } = edits;
				saveEdits(rest);
			} else { saveEdits({ ...edits, [draft.id]: next }); }
		} else if (saved) { setWorking(all => ({ ...all, [key]: next })); }
		else { setManual(next); }
	}

	function saveConfig(next: ApiConfig) {
		setConfig(next);
		post({ type: 'apiSaveConfig', config: next });
	}

	function makeSaved(scope: ApiScope, request: ApiRequest, name: string) {
		const item = { ...readRequest(request), id: crypto.randomUUID(), name };
		saveList(scope, [...listRef.current[scope], item]);
		open({ kind: scope, id: item.id });
	}

	function savedAction(scope: ApiScope, item: SavedRequest, action: SavedAction, name?: string) {
		const target = { kind: scope, id: item.id } as const;
		const targetKey = sourceKey(target);
		const isOpen = key === targetKey;
		const list = listRef.current[scope];
		if (action === 'rename' && name) {
			saveList(scope, list.map(old => old.id === item.id ? { ...old, name } : old));
		} else if (action === 'duplicate') {
			makeSaved(scope, ownRequest(working, targetKey) ?? item, item.name + ' 복사본');
		} else if (action === 'move') {
			const next = ownRequest(working, targetKey) ?? item;
			const other = scope === 'saved' ? 'shared' : 'saved';
			const moved = { ...readRequest(next), id: crypto.randomUUID(), name: item.name };
			pendingMoves.current.set(moved.id, { scope, id: item.id });
			saveList(other, [...listRef.current[other], moved]);
			if (isOpen) { open({ kind: other, id: moved.id }); }
		} else if (action === 'delete') {
			if (isOpen) { open(newSource); }
			saveList(scope, list.filter(old => old.id !== item.id));
			setWorking(({ [targetKey]: _previous, ...rest }) => rest);
		}
	}

	function save() {
		if ((source.kind === 'saved' || source.kind === 'shared') && saved) {
			saveList(source.kind, listRef.current[source.kind].map(item => item.id === saved.id ? { ...req, id: saved.id, name: saved.name } : item));
			setWorking(({ [key]: _previous, ...rest }) => rest);
			notify('요청을 저장했습니다.');
		} else { setDialog('save'); }
	}

	function runHere(target: ApiSource, request: ApiRequest) {
		const item = target.kind === 'saved' || target.kind === 'shared' ? lists[target.kind].find(row => row.id === target.id) : undefined;
		const name = item?.name ?? (target.kind === 'new' ? '새 요청' : target.id);
		if (target.kind !== 'shared') { open(target, request); }
		send(target, request, name, target.kind === 'shared');
	}

	function importRequest({ request, insecure }: ImportedRequest) {
		makeSaved('saved', { ...request, ...insecure && { insecure } }, request.method + ' ' + urlPath(request.url).split('?')[0]);
	}

	const closeDialog = () => setDialog(undefined);
	return <section className={`api-test${sidebar ? '' : ' api-sidebar-closed'}`} aria-label="API 테스트"
		onKeyDown={event => { if (isUndoRedo(event.nativeEvent)) { event.stopPropagation(); } }}>
		{sidebar && <ApiSidebar source={source} drafts={drafts} edits={edits} lists={lists} status={status} env={config?.active}
			cookieCount={cookies.length} ready={ready} onNew={() => {
				open(newSource);
				requestAnimationFrame(() => urlInput.current?.focus());
			}} onImport={() => setDialog('curl')} onEnv={() => setDialog('environment')} onCookies={() => setDialog('cookies')}
			onOpen={open} onRun={runHere} onReset={id => {
				const { [id]: _previous, ...rest } = edits;
				saveEdits(rest, true);
				if (draft?.id === id) { open({ kind: 'draft', id }); }
			}} onAdd={scope => makeSaved(scope, emptyRequest(), `요청 ${listRef.current[scope].length + 1}`)}
			onSavedAction={savedAction} />}
		<div className="api-main">
			<div className="api-main-tools">
				<button type="button" className="api-ghost" aria-expanded={sidebar} onClick={() => setSidebar(!sidebar)}>
					<ApiIcon name="layout-sidebar-left" />요청 목록
				</button>
			</div>
			{ready ? <>
				<ApiRequestPane key={`${key}:${epoch}`} req={req} title={title} kind={sourceLabel || undefined} config={config} cookies={cookies}
					datasets={datasets} urlInput={urlInput} sending={sending} saveReady={ready} tlsError={isTlsCertError(result?.error)}
					onPatch={update} onSend={() => send(source, req, title)} onCancel={cancel} onSave={save}
					onEnv={name => { if (config) { saveConfig({ ...config, active: name }); } }} onCookies={() => setDialog('cookies')} />
				<ApiResponsePane pending={sending} cancelled={cancelled} result={result} responseId={result?.id} />
			</> : <EmptyState kind="loading">API 요청을 불러오는 중입니다.</EmptyState>}
		</div>
		{dialog === 'environment' && config && <EnvironmentDialog config={config} onSave={saveConfig} onClose={closeDialog} />}
		{dialog === 'cookies' && <CookieDialog cookies={cookies} requestUrl={resolveRequest(req, env).url} onClose={closeDialog} />}
		{dialog === 'curl' && <CurlDialog onImport={importRequest} onClose={closeDialog} />}
		{dialog === 'save' && <SaveRequestDialog title={draft?.id ?? (req.method + ' ' + urlPath(req.url).split('?')[0])}
			onSave={(scope, name) => makeSaved(scope, req, name)} onClose={closeDialog} />}
	</section>;
}
