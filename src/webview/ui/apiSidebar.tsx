// API 탭 왼쪽 목록: 화면 API(화면에서 찾은 호출과 이 화면에 저장한 요청)와 공용 API, 아래 환경·쿠키
import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import type { SavedRequest } from '../../core/apiTest';
import { ApiIcon, RenameInput, statusClass } from './apiControls';
import type { ApiScope } from './apiRequestStore';
import { sourceKey, type ApiSource, type RunStatus, type useApiSession } from './apiSession';

export type ApiPopupName = 'env' | 'cookies' | 'curl';
/** 이름을 고치는 중인 요청과 입력칸 자리 */
export interface Renaming { scope: ApiScope; id: string; where: 'side' | 'title' }

/** 목록 둘째 줄: {{baseUrl}}과 호스트를 뺀 경로 */
export const pathOf = (url: string) => url.replace(/^\{\{[^}]*\}\}/, '').replace(/^[a-z][\w+.-]*:\/\/[^/?#]*/i, '') || url || '/';

function Method({ method }: { method: string }) {
	const short = method === 'DELETE' ? 'DEL' : method === 'OPTIONS' ? 'OPT' : method;
	return <span className={clsx('api-method', method.toLowerCase())}>{short}</span>;
}

/** 목록 한 줄. actions는 마우스를 올리거나 포커스가 있을 때 보인다(바로 보내기는 늘 보임) */
function ListItem({ method, name, sub, title, active, status, actions, onRun, onOpen, onRename }: {
	method: string; name: string; sub: string; title: string; active: boolean; status?: RunStatus; actions?: ReactNode;
	onRun(): void; onOpen(): void; onRename?(): void;
}) {
	const last = typeof status === 'number' ? ` (마지막 응답 ${status})` : status === 'error' ? ' (마지막 전송 실패)' : '';
	return <div className={clsx('api-item', { active })}>
		<button type="button" className="api-item-main" title={title} aria-current={active || undefined} onClick={onOpen} onDoubleClick={onRename}>
			<Method method={method} />
			<span className="api-item-text"><span className="api-item-name">{name}</span><span className="api-item-sub">{sub}</span></span>
		</button>
		{actions && <span className="api-item-actions">{actions}</span>}
		<button type="button" className={clsx('api-item-run codicon', status === 'running' ? 'codicon-loading codicon-modifier-spin' : 'codicon-play',
			status !== undefined && status !== 'running' && statusClass(status === 'error' ? undefined : status))}
			title={status === 'running' ? '보내는 중' : '바로 보내기' + last} aria-label={name + ' 바로 보내기'} disabled={status === 'running'} onClick={onRun} />
	</div>;
}

export function ApiSidebar({ api, open, popup, renaming, onPopup, onRenaming, onRename, onAdd }: {
	api: ReturnType<typeof useApiSession>; open: boolean; popup?: ApiPopupName; renaming?: Renaming;
	onPopup(popup: ApiPopupName): void; onRenaming(renaming: Renaming): void; onRename(name?: string): void; onAdd(scope: ApiScope): void;
}) {
	const { config, drafts, edits, lists, ready, status } = api;
	const show = (target: ApiSource) => { if (sourceKey(target) !== api.key) { api.open(target); } };

	function savedItem(scope: ApiScope, item: SavedRequest) {
		const target = { kind: scope, id: item.id } as const, key = sourceKey(target);
		const rename = () => onRenaming({ scope, id: item.id, where: 'side' });
		if (renaming?.where === 'side' && renaming.scope === scope && renaming.id === item.id) {
			return <div key={key} className="api-item"><RenameInput name={item.name} className="api-item-rename" onDone={onRename} /></div>;
		}
		return <ListItem key={key} method={item.method} name={item.name} sub={pathOf(item.url)} title={item.url || item.name} active={api.key === key}
			status={status[key]} onRun={() => api.run(target, item, item.name)} onOpen={() => show(target)} onRename={rename} actions={<>
				<button type="button" className="icon codicon codicon-edit" title="이름 변경" aria-label={item.name + ' 이름 변경'} onClick={rename} />
				<button type="button" className="icon codicon codicon-trash" title="삭제" aria-label={item.name + ' 삭제'} onClick={() => api.remove(scope, item.id)} />
			</>} />;
	}
	const addButton = (scope: ApiScope, label: string) =>
		<button type="button" className="icon codicon codicon-add" title={label} aria-label={label} disabled={!ready} onClick={() => onAdd(scope)} />;

	return <aside className="api-side" aria-label="API 요청 목록" inert={!open}>
		<div className="api-side-scroll">
			<section className="api-side-section" aria-label="화면 API">
				<header className="api-side-head">
					<span title="이 화면의 Transaction·DataObject와 이 화면에서 만든 요청">화면 API</span>
					<button type="button" className="icon codicon codicon-terminal" title="cURL 가져오기 (Chrome 개발자 도구 Copy as cURL)" aria-label="cURL 가져오기"
						disabled={!ready} onClick={() => onPopup('curl')} />
					{addButton('saved', '화면 API 추가')}
				</header>
				{drafts.map(draft => {
					const target = { kind: 'draft', id: draft.id } as const, key = sourceKey(target), request = api.draftRequest(draft);
					return <ListItem key={key} method={request.method} name={draft.id} sub={request.url || draft.rawUrl ? pathOf(request.url || draft.rawUrl) : 'URL 없음'}
						title={request.url || draft.rawUrl || 'URL이 비어 있습니다. 직접 입력해 주세요.'} active={api.key === key} status={status[key]}
						onRun={() => api.run(target, request, draft.id)} onOpen={() => show(target)}
						actions={Object.hasOwn(edits, draft.id) && <button type="button" className="icon codicon codicon-discard"
							title="고친 내용을 지우고 화면 기준으로 되돌립니다." aria-label={draft.id + ' 초기화'} onClick={() => api.reset(draft.id)} />} />;
				})}
				{lists.saved.map(item => savedItem('saved', item))}
				{!drafts.length && !lists.saved.length && <p className="api-side-empty">
					{ready ? '이 화면에 Transaction·DataObject 호출이 없습니다. 추가 버튼으로 요청을 만들어 주세요.' : '불러오는 중입니다.'}</p>}
			</section>
			<section className="api-side-section" aria-label="공용 API">
				<header className="api-side-head">
					<span title="로그인처럼 모든 화면에서 쓰는 요청입니다. 바로 보내면 받은 쿠키가 모든 화면 요청에 붙습니다.">공용 API</span>
					{addButton('shared', '공용 API 추가')}
				</header>
				{lists.shared.map(item => savedItem('shared', item))}
				{!lists.shared.length && <p className="api-side-empty">{ready ? '로그인 같은 공용 API를 저장해 주세요.' : '불러오는 중입니다.'}</p>}
			</section>
		</div>
		<footer className="api-side-foot">
			<label className="api-env" title="환경 선택"><ApiIcon name="server-environment" />
				<select value={config?.active ?? ''} aria-label="환경 선택" disabled={!config}
					onChange={event => { if (config) { api.saveConfig({ ...config, active: event.target.value }); } }}>
					{config?.environments.map(({ name }) => <option key={name} value={name}>{name}</option>)}
				</select>
			</label>
			<button type="button" className={clsx('api-foot-btn', { active: popup === 'env' })} title="환경 변수({{baseUrl}} 등)와 공통 헤더" aria-label="환경 변수"
				disabled={!config} onClick={() => onPopup('env')}><ApiIcon name="symbol-variable" /></button>
			<button type="button" className={clsx('api-foot-btn', { active: popup === 'cookies' })} title="쿠키(Cookie Jar): 로그인 세션" aria-label="쿠키"
				onClick={() => onPopup('cookies')}><ApiIcon name="key" /><span className="api-test-badge">{api.cookies.length}</span></button>
		</footer>
	</aside>;
}
