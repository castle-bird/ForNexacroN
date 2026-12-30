import { useState, type ReactNode } from 'react';
import type { ApiRequest, SavedRequest } from '../../core/apiTest';
import type { TransactionDraft } from '../../core/apiDrafts';
import { ApiIcon } from './apiRequestPane';
import { statusClass } from './apiResponsePane';

export type ApiScope = 'saved' | 'shared';
export type ApiSource =
	| { kind: 'new' }
	| { kind: 'draft' | ApiScope; id: string };
export type RunStatus = number | 'error' | 'running';
export type SavedAction = 'rename' | 'duplicate' | 'delete' | 'move';
export const sourceKey = (source: ApiSource) => source.kind === 'new' ? source.kind : source.kind + ':' + source.id;
export const urlPath = (url: string) => url.replace(/^\{\{[^}]*\}\}/, '').replace(/^[a-z][\w+.-]*:\/\/[^/?#]*/i, '') || url || '/';

const scopeLabels: Record<ApiScope, string> = { saved: '화면 API', shared: '공용 API' };

function RequestItem({ request, name, source, active, status, modified, typeLabel, actions, onOpen, onRun }: {
	request: ApiRequest; name: string; source: ApiSource; active: boolean; status?: RunStatus; modified?: boolean;
	typeLabel?: string; actions?: ReactNode; onOpen(): void; onRun(): void;
}) {
	const statusText = status === 'running' ? '전송 중' : status === 'error' ? '이전 요청 실패' : status ? 'HTTP ' + status : '';
	return <div className={`api-item${active ? ' active' : ''}`}>
		<button type="button" className="api-item-main" title={request.url || name} onClick={onOpen}
			aria-current={active ? 'true' : undefined}>
			<span className={`api-method ${request.method.toLowerCase()}`}>{request.method}</span>
			<span className="api-item-text">
				<span className="api-item-name" title={modified ? name + ' · 수정된 초안' : name}>
					<span>{name}</span>{modified && <ApiIcon name="circle-filled" />}
				</span>
				<span className="api-item-sub">{typeLabel && typeLabel + ' · '}{urlPath(request.url)}</span>
			</span>
		</button>
		{actions}
		<button type="button" className={`api-item-run codicon codicon-${status === 'running' ? 'loading codicon-modifier-spin' : 'play'} ${
			typeof status === 'number' ? statusClass(status) : status === 'error' ? 'failed' : ''
		}`} title={statusText ? name + ' 전송 · ' + statusText : name + ' 전송'}
			aria-label={name + ' 전송' + (statusText ? ' · ' + statusText : '')}
			disabled={status === 'running' || !request.url.trim() || source.kind === 'new'} onClick={onRun} />
	</div>;
}

function RenameRequest({ name, onSave, onClose }: {
	name: string; onSave(name: string): void; onClose(): void;
}) {
	const [value, setValue] = useState(name);
	return <form className="api-item-rename" onSubmit={event => {
		event.preventDefault();
		if (value.trim()) { onSave(value.trim()); }
	}} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
		<input value={value} autoFocus aria-label="요청 이름" onFocus={event => event.currentTarget.select()}
			onChange={event => setValue(event.target.value)} />
		<button type="submit" className="api-icon codicon codicon-check" aria-label="이름 저장" disabled={!value.trim()} />
		<button type="button" className="api-icon codicon codicon-close" aria-label="이름 변경 취소" onClick={onClose} />
	</form>;
}

export function ApiSidebar({ source, drafts, edits, lists, status, env, cookieCount, ready, onNew, onImport, onEnv,
	onCookies, onOpen, onRun, onReset, onAdd, onSavedAction,
}: {
	source: ApiSource; drafts: TransactionDraft[]; edits: Record<string, ApiRequest>; lists: Record<ApiScope, SavedRequest[]>;
	status: Record<string, RunStatus>; env?: string; cookieCount: number; ready: boolean;
	onNew(): void; onImport(): void; onEnv(): void; onCookies(): void;
	onOpen(source: ApiSource, request: ApiRequest): void; onRun(source: ApiSource, request: ApiRequest): void;
	onReset(id: string): void; onAdd(scope: ApiScope): void;
	onSavedAction(scope: ApiScope, item: SavedRequest, action: SavedAction, name?: string): void;
}) {
	const [expanded, setExpanded] = useState('');
	const [renaming, setRenaming] = useState('');
	const active = sourceKey(source);
	return <aside className="api-side" aria-label="API 요청 목록">
		<div className="api-side-actions">
			<button type="button" className="api-ghost" onClick={onNew}><ApiIcon name="add" />새 요청</button>
			<button type="button" className="api-ghost" disabled={!ready} onClick={onImport}><ApiIcon name="terminal" />cURL 가져오기</button>
		</div>
		<div className="api-side-scroll">
			<section className="api-side-section">
				<h3 className="api-side-head">화면 Transaction / DataObject</h3>
				{!drafts.length && <p className="api-side-empty">발견된 호출이 없습니다.</p>}
				{drafts.map(draft => {
					const target: ApiSource = { kind: 'draft', id: draft.id };
					const key = sourceKey(target);
					const edited = Object.hasOwn(edits, draft.id);
					const request = edited ? edits[draft.id] : draft.request;
					return <RequestItem key={key} source={target} name={draft.id} request={request} active={active === key}
						typeLabel={draft.kind === 'transaction' ? 'Transaction' : 'DataObject'} status={status[key]} modified={edited}
						onOpen={() => onOpen(target, request)} onRun={() => onRun(target, request)}
						actions={edited && <button type="button" className="api-icon codicon codicon-discard" title="초안 초기화"
							aria-label={draft.id + ' 초안 초기화'} onClick={() => onReset(draft.id)} />} />;
				})}
			</section>
			{(['saved', 'shared'] as const).map(scope => <section className="api-side-section" key={scope}>
				<h3 className="api-side-head">{scopeLabels[scope]}
					<button type="button" className="api-icon codicon codicon-add" aria-label={scopeLabels[scope] + ' 추가'}
						title={scopeLabels[scope] + ' 추가'} disabled={!ready} onClick={() => onAdd(scope)} />
				</h3>
				{!lists[scope].length && <p className="api-side-empty">{ready ? '저장된 요청이 없습니다.' : '불러오는 중입니다.'}</p>}
				{lists[scope].map(item => {
					const target: ApiSource = { kind: scope, id: item.id };
					const key = sourceKey(target);
					const action = (kind: SavedAction, name?: string) => { onSavedAction(scope, item, kind, name); setExpanded(''); setRenaming(''); };
					return <div key={key}>
						{renaming === key ? <RenameRequest name={item.name} onSave={name => action('rename', name)} onClose={() => setRenaming('')} />
							: <RequestItem source={target} name={item.name} request={item} active={active === key}
								status={status[key]} onOpen={() => onOpen(target, item)} onRun={() => onRun(target, item)}
								actions={<button type="button" className="api-icon codicon codicon-ellipsis" title="요청 관리"
									aria-label={item.name + ' 관리'} aria-expanded={expanded === key}
									onClick={() => setExpanded(expanded === key ? '' : key)} />} />}
						{expanded === key && renaming !== key && <div className="api-item-actions">
							<button type="button" className="api-ghost" onClick={() => setRenaming(key)}><ApiIcon name="edit" />이름 변경</button>
							<button type="button" className="api-ghost" onClick={() => action('duplicate')}><ApiIcon name="copy" />복제</button>
							<button type="button" className="api-ghost" onClick={() => action('move')}><ApiIcon name="move" />
								{scopeLabels[scope === 'saved' ? 'shared' : 'saved']}로 이동
							</button>
							<button type="button" className="api-ghost" onClick={() => action('delete')}><ApiIcon name="trash" />삭제</button>
						</div>}
					</div>;
				})}
			</section>)}
		</div>
		<div className="api-side-foot">
			<button type="button" className="api-foot-btn" disabled={!env} onClick={onEnv}>
				<ApiIcon name="settings-gear" />환경 변수{env && <span className="api-test-badge" title={env}>{env}</span>}
			</button>
			<button type="button" className="api-foot-btn" onClick={onCookies}>
				<ApiIcon name="database" />쿠키<span className="api-test-badge">{cookieCount}</span>
			</button>
		</div>
	</aside>;
}
