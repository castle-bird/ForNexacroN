// API 탭 요청 카드: 제목·종류, 주소줄, 경고, Body·Params·Headers·Cookies
import { useId, useMemo, useState, type RefObject } from 'react';
import { clsx } from 'clsx';
import { API_METHODS, queryParams, resolveRequest, withParams, type ApiRequest, type ResolvedRequest } from '../../core/apiTest';
import { effectiveCookieHeader, matchCookies } from '../../core/apiCookies';
import type { NexacroDataset } from '../../core/nexacroData';
import { ApiBodyEditor, readBody } from './apiBodyEditor';
import { ApiIcon, KeyValueTable, RenameInput, TabStrip } from './apiControls';
import { isDatasetMode } from './apiDatasetEditor';
import type { useApiSession } from './apiSession';
import { EmptyState } from './emptyState';
import { Segmented } from './segmented';

type RequestTab = 'Body' | 'Params' | 'Headers' | 'Cookies';
type Session = ReturnType<typeof useApiSession>;

/** Cookies 탭: 확장 호스트와 같은 규칙(effectiveCookieHeader)으로 실제 보낼 값을 보여 준다 */
function RequestCookies({ api, req, resolved, onPatch }: {
	api: Session; req: ApiRequest; resolved: ResolvedRequest; onPatch(patch: Partial<ApiRequest>): void;
}) {
	const id = useId();
	const { url, cookie } = resolved, now = Date.now();
	const inHeaders = headerCookie(resolved);
	const jar = matchCookies(api.cookies, url, now);
	return <div className="api-test-cookies">
		<p className="api-test-note">{cookie ? '아래에 직접 입력한 Cookie 값만 보냅니다(Cookie Jar는 쓰지 않습니다).'
			: inHeaders ? 'Headers에 지정한 Cookie가 같은 이름의 Cookie Jar 값보다 우선합니다.'
				: jar.length ? `Cookie Jar에서 이 주소와 맞는 쿠키 ${jar.length}개를 자동으로 붙입니다.`
					: '이 주소에 붙을 쿠키가 없습니다. 공용 API의 로그인 요청을 먼저 보내 보세요.'}</p>
		{cookie || inHeaders ? <div className="api-test-cookie-line"><b>Cookie</b>: {effectiveCookieHeader(api.cookies, url, now, cookie, inHeaders)}</div>
			: jar.map(({ name, value, domain, path }) => <div key={domain + path + name} className="api-test-cookie-line">
				<b>{name}</b>={value}<span className="api-test-item-sub">{domain}{path}</span></div>)}
		<label className="api-test-label" htmlFor={id}>Cookie 직접 입력
			<span className="api-test-item-sub">세미콜론(;) 또는 줄바꿈으로 구분 · 입력하면 Cookie Jar 대신 보냄</span></label>
		<textarea id={id} className="api-test-code short" value={req.cookie} spellCheck={false} placeholder="예: JSESSIONID=abc123; theme=dark"
			onChange={event => onPatch({ cookie: event.target.value })} />
	</div>;
}

const headerCookie = ({ headers }: ResolvedRequest) => headers.find(([name, value]) => name.toLowerCase() === 'cookie' && value.trim())?.[1];

function RequestTabs({ api, req, resolved, datasets, onPatch }: {
	api: Session; req: ApiRequest; resolved: ResolvedRequest; datasets: NexacroDataset[]; onPatch(patch: Partial<ApiRequest>): void;
}) {
	const { bodyMode, body } = req, { env } = api;
	// 본문 없는 요청(GET 등)은 Params부터
	const [tab, setTab] = useState<RequestTab>(bodyMode === 'none' ? 'Params' : 'Body');
	const [table, setTable] = useState(true);
	const model = useMemo(() => readBody(bodyMode, body), [bodyMode, body]);
	const params = queryParams(req.url);
	const manual = resolved.cookie || headerCookie(resolved);
	const common = env?.headers.filter(header => header.enabled && header.key.trim()).length;
	return <TabStrip<RequestTab> id={`api-request-${useId()}`} label="요청 설정" value={tab} onChange={setTab} tabs={[
		['Body', model.payload?.datasets.length || undefined],
		['Params', params.length || undefined],
		['Headers', req.headers.length || undefined],
		['Cookies', manual ? '직접' : matchCookies(api.cookies, resolved.url, Date.now()).length],
	]} end={tab === 'Body' && isDatasetMode(bodyMode) && <Segmented value={table ? 'Dataset' : '원문'} options={['Dataset', '원문']}
		aria-label="본문 편집 보기" onChange={view => setTable(view === 'Dataset')} />}>
		{tab === 'Body' && <ApiBodyEditor req={req} model={model} datasets={datasets} table={table && isDatasetMode(bodyMode)} onTable={setTable} onPatch={onPatch} />}
		{tab === 'Params' && <KeyValueTable rows={params} onChange={rows => onPatch({ url: withParams(req.url, rows) })} addLabel="파라미터 추가" />}
		{tab === 'Headers' && <>
			<KeyValueTable rows={req.headers} toggle onChange={headers => onPatch({ headers })} keyHint="헤더 이름" addLabel="헤더 추가" />
			{!!common && <p className="api-test-note">{env?.name} 환경의 공통 헤더 {common}개도 함께 보냅니다. 같은 이름이면 이 요청의 값이 우선합니다.</p>}
		</>}
		{tab === 'Cookies' && <RequestCookies api={api} req={req} resolved={resolved} onPatch={onPatch} />}
	</TabStrip>;
}

const KIND_LABELS = { transaction: 'Transaction', dataObject: 'DataObject', saved: '화면 API', shared: '공용 API' };

export function ApiRequestPane({ api, datasets, urlInput, sideOpen, renaming, onSide, onRenaming, onRename, onOpenEnv }: {
	api: Session; datasets: NexacroDataset[]; urlInput: RefObject<HTMLInputElement | null>; sideOpen: boolean; renaming: boolean;
	onSide(): void; onRenaming(): void; onRename(name?: string, entered?: boolean): void; onOpenEnv(): void;
}) {
	const { env, source, draft, req, title, sending } = api;
	const resolved = useMemo(() => req && resolveRequest(req, env), [req, env]);
	const scope = source.kind === 'saved' || source.kind === 'shared' ? source.kind : undefined;
	const editable = !!scope, kind = draft?.kind ?? scope;
	const patch = (part: Partial<ApiRequest>) => { api.update(part); };
	const noUrl = req && !req.url.trim() ? ['요청 URL이 비어 있습니다. URL을 직접 입력해 주세요.'] : [];
	const warnings = [...draft?.warnings ?? [], ...noUrl];
	return <section className="api-card api-test-request" aria-label="API 요청">
		<div className="api-card-head">
			<button type="button" className={clsx('icon codicon codicon-layout-sidebar-left', { active: sideOpen })} title={sideOpen ? '목록 접기' : '목록 펼치기'}
				aria-label="요청 목록" aria-expanded={sideOpen} onClick={onSide} />
			{renaming ? <RenameInput name={title} className="api-card-rename" onDone={onRename} />
				: title && <span className={clsx('api-card-title', { editable })} title={editable ? `${title} (더블클릭하여 이름 변경)` : title}
					onDoubleClick={editable ? onRenaming : undefined}>{title}</span>}
			{kind && <span className={clsx('api-kind', kind)}>{KIND_LABELS[kind]}</span>}
			{draft && Object.hasOwn(api.edits, draft.id) && <button type="button" className="api-chip" title="고친 내용을 지우고 화면 기준으로 되돌립니다."
				onClick={() => api.reset(draft.id)}><ApiIcon name="discard" />초기화</button>}
			{req?.insecure && <button type="button" className="api-chip warn" title="이 요청은 HTTPS 인증서 검증을 건너뜁니다. 누르면 다시 검증합니다."
				onClick={() => patch({ insecure: false })}><ApiIcon name="unlock" />SSL 검증 꺼짐<ApiIcon name="close" /></button>}
			<span className="api-test-spacer" />
		</div>
		{!api.ready ? <div className="api-test-res-empty"><EmptyState kind="loading">API 요청을 불러오고 있습니다…</EmptyState></div>
			: !req || !resolved ? <div className="api-test-res-empty"><EmptyState icon="list-unordered">왼쪽 목록에서 API를 고르거나 추가 버튼으로 만들어 주세요.</EmptyState></div>
				: <>
					<form className="api-bar" onSubmit={event => { event.preventDefault(); if (!sending) { api.send(source, req, title); } }}>
						<select className={clsx('api-bar-method', req.method.toLowerCase())} value={req.method} aria-label="HTTP 메서드"
							onChange={event => patch({ method: event.target.value })}>
							{[...new Set([...API_METHODS, req.method])].map(method => <option key={method} value={method}>{method}</option>)}
						</select>
						<input ref={urlInput} className="api-test-url" value={req.url} placeholder="{{baseUrl}}/api/example.do" aria-label="요청 URL" spellCheck={false}
							onChange={event => patch({ url: event.target.value })} />
						{sending ? <button type="button" className="api-bar-send cancel" onClick={api.cancel}><ApiIcon name="debug-stop" />취소</button>
							: <button type="submit" className="api-bar-send" title="보내기 (Enter, 본문에서는 Ctrl+Enter)"
								disabled={!api.config || !req.url.trim() || resolved.missing.length > 0}><ApiIcon name="play" />보내기</button>}
					</form>
					{warnings.length > 0 && <div className="api-test-warn api-test-notices" role="status"><ApiIcon name="warning" />
						<span>{warnings.map((warning, index) => <span key={index}>{warning}</span>)}</span></div>}
					{resolved.missing.length > 0 && <div className="api-test-warn" role="status"><ApiIcon name="warning" />
						<span>{env ? `${env.name} 환경에` : '선택한 환경에'} 없는 변수: {resolved.missing.map(name => `{{${name}}}`).join(', ')}</span>
						<button type="button" className="api-test-link" onClick={onOpenEnv}>환경 변수 설정</button></div>}
					<RequestTabs key={`${api.key}:${api.epoch}`} api={api} req={req} resolved={resolved} datasets={datasets} onPatch={patch} />
				</>}
	</section>;
}
