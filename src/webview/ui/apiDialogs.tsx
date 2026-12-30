import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ApiConfig, ApiCookie, ApiEnvironment } from '../../core/apiTest';
import { parseCookieString } from '../../core/apiCookies';
import { parseCurl, type ImportedRequest } from '../../core/apiCurl';
import { errorMessage } from '../../core/errors';
import { post } from '../host';
import { ApiIcon, ApiKeyValueTable, emptyField } from './apiRequestPane';
import type { ApiScope } from './apiSidebar';
import { EmptyState } from './emptyState';
import { usePopupWindow } from './popupWindow';

function ApiPopup({ title, icon, wide, onClose, children, footer }: {
	title: string; icon: string; wide?: boolean; onClose(): void; children: ReactNode; footer?: ReactNode;
}) {
	const { popupProps, titleProps, resizeHandles } = usePopupWindow({ onClose, autoHeight: true });
	return createPortal(<dialog {...popupProps} className={`api-test-pop${wide ? ' wide' : ''}`} aria-label={title}>
		<div className="api-test-pop-head" {...titleProps}>
			<ApiIcon name={icon} /><span className="api-test-pop-title">{title}</span>
			<button type="button" className="api-icon codicon codicon-close" title="닫기" aria-label="닫기"
				onPointerDown={event => event.stopPropagation()} onClick={onClose} />
		</div>
		<div className="api-test-pop-body">{children}</div>
		{footer && <div className="api-test-pop-foot">{footer}</div>}
		{resizeHandles}
	</dialog>, document.body);
}

export function EnvironmentDialog({ config, onSave, onClose }: {
	config: ApiConfig; onSave(config: ApiConfig): void; onClose(): void;
}) {
	const [environments, setEnvironments] = useState(config.environments);
	const [active, setActive] = useState(() => Math.max(0, config.environments.findIndex(env => env.name === config.active)));
	const [selected, setSelected] = useState(active);
	const [timeout, setTimeoutText] = useState(String(config.timeoutMs));
	const [problem, setProblem] = useState('');
	const env = environments[selected];
	const updateEnv = (patch: Partial<ApiEnvironment>) => setEnvironments(all => all.map((item, i) => i === selected ? { ...item, ...patch } : item));

	function addEnv() {
		let index = 1;
		while (environments.some(item => item.name === '환경 ' + index)) { index++; }
		setEnvironments([...environments, { name: '환경 ' + index, variables: [{ key: 'baseUrl', value: '' }], headers: [] }]);
		setSelected(environments.length);
	}
	function removeEnv() {
		if (environments.length <= 1) { return; }
		const next = environments.filter((_, i) => i !== selected);
		setEnvironments(next);
		setActive(active === selected ? 0 : active > selected ? active - 1 : active);
		setSelected(Math.min(selected, next.length - 1));
	}
	function save() {
		const ms = Number(timeout);
		const next = environments.map(item => ({
			...item, name: item.name.trim(),
			variables: item.variables.map(variable => ({ ...variable, key: variable.key.trim() })).filter(variable => variable.key),
		}));
		const names = next.map(item => item.name);
		if (!Number.isInteger(ms) || ms < 1000 || ms > 600000) {
			setProblem('대기 시간을 1,000~600,000 ms 사이 정수로 입력해 주세요.');
		} else if (names.includes('') || new Set(names).size !== names.length) {
			setProblem('환경 이름을 중복 없이 입력해 주세요.');
		} else if (next.some(item => new Set(item.variables.map(variable => variable.key)).size !== item.variables.length)) {
			setProblem('같은 환경의 변수 이름은 서로 달라야 합니다.');
		} else {
			onSave({ environments: next, active: next[active].name, timeoutMs: ms });
			onClose();
		}
	}
	return <ApiPopup title="환경 변수" icon="settings-gear" wide onClose={onClose} footer={<>
		<button type="button" className="btn btn-secondary" onClick={onClose}>취소</button>
		<button type="button" className="btn btn-primary" onClick={save}>저장</button>
	</>}>
		<div className="api-test-row api-test-env-tools">
			<label>편집할 환경 <select value={selected} onChange={event => setSelected(Number(event.target.value))}>
				{environments.map((item, index) => <option key={index} value={index}>{item.name || '이름 없는 환경'}{active === index ? ' · 활성' : ''}</option>)}
			</select></label>
			<button type="button" className="api-ghost" onClick={addEnv}><ApiIcon name="add" />환경 추가</button>
			<button type="button" className="api-ghost" disabled={environments.length <= 1} onClick={removeEnv}><ApiIcon name="trash" />환경 삭제</button>
		</div>
		<div className="api-test-row api-test-env-tools">
			<label>환경 이름 <input value={env.name} onChange={event => updateEnv({ name: event.target.value })} /></label>
			<label><input type="checkbox" checked={active === selected} disabled={active === selected} onChange={() => setActive(selected)} /> 활성 환경</label>
			<label>대기 시간 (ms) <input type="number" min={1000} max={600000} step={1} value={timeout}
				onChange={event => setTimeoutText(event.target.value)} /></label>
		</div>
		<h3 className="api-test-label">변수</h3>
		<div className="api-test-kv">
			{env.variables.map((variable, index) => {
				const change = (patch: Partial<typeof variable>) => updateEnv({
					variables: env.variables.map((item, i) => i === index ? { ...item, ...patch } : item),
				});
				return <div className="api-test-kv-row" key={index}>
					<input aria-label={`${index + 1}행 변수 이름`} placeholder="baseUrl" spellCheck={false}
						value={variable.key} onChange={event => change({ key: event.target.value })} />
					<input aria-label={`${index + 1}행 변수 값`} placeholder="값" spellCheck={false}
						type={variable.secret ? 'password' : 'text'} autoComplete="off" value={variable.value}
						readOnly={/[\r\n]/.test(variable.value)} onChange={event => change({ value: event.target.value })} />
					<label className="api-secret"><input type="checkbox" checked={!!variable.secret}
						onChange={event => change({ secret: event.target.checked })} /> 비밀</label>
					<button type="button" className="api-icon codicon codicon-trash" aria-label={`${index + 1}행 변수 삭제`}
						onClick={() => updateEnv({ variables: env.variables.filter((_, i) => i !== index) })} />
				</div>;
			})}
			<button type="button" className="api-test-add" onClick={() => updateEnv({ variables: [...env.variables, { key: '', value: '' }] })}>
				<ApiIcon name="add" />변수 추가
			</button>
		</div>
		<h3 className="api-test-label">공통 헤더</h3>
		<ApiKeyValueTable rows={env.headers} onChange={headers => updateEnv({ headers })} add={emptyField} toggle addLabel="헤더 추가" />
		{problem && <div className="api-test-error" role="alert">{problem}</div>}
	</ApiPopup>;
}

export function CookieDialog({ cookies, requestUrl, onClose }: {
	cookies: ApiCookie[]; requestUrl: string; onClose(): void;
}) {
	const [url, setUrl] = useState(requestUrl.includes('{{') ? '' : requestUrl);
	const [raw, setRaw] = useState('');
	const [problem, setProblem] = useState('');
	const [clear, setClear] = useState(false);
	return <ApiPopup title="쿠키 저장소" icon="database" wide onClose={onClose} footer={<>
		{clear && <span className="api-test-error" role="status">저장된 쿠키를 모두 지울까요?</span>}
		<button type="button" className="btn btn-secondary" disabled={!cookies.length} onClick={() => {
			if (clear) { post({ type: 'apiSetCookies', clear: true }); }
			setClear(!clear);
		}}>{clear ? '모두 삭제 확인' : '모두 삭제'}</button>
		<button type="button" className="btn btn-secondary" onClick={onClose}>닫기</button>
	</>}>
		<form className="api-test-cookie-form" onSubmit={event => {
			event.preventDefault();
			const add = parseCookieString(raw, url.trim());
			if (!add.length) { setProblem('HTTP(S) 주소와 Cookie: name=value 형식을 확인해 주세요.'); return; }
			post({ type: 'apiSetCookies', add });
			setRaw('');
			setProblem('');
			setClear(false);
		}}>
			<label>쿠키를 보낼 주소<input value={url} placeholder="https://example.com" spellCheck={false}
				onChange={event => setUrl(event.target.value)} /></label>
			<label>Cookie 헤더<textarea rows={2} value={raw} placeholder="Cookie: name=value; other=value"
				onChange={event => setRaw(event.target.value)} /></label>
			<button className="btn btn-secondary" type="submit" disabled={!raw.trim() || !url.trim()}><ApiIcon name="add" />쿠키 추가</button>
		</form>
		{problem && <div className="api-test-error" role="alert">{problem}</div>}
		{cookies.length ? <div className="api-test-jar">
			{cookies.map(cookie => <div key={JSON.stringify([cookie.name, cookie.domain, cookie.path])} className="api-test-jar-item">
				<div className="api-test-jar-head">
					<strong className="api-test-jar-name" title={cookie.name}>{cookie.name}</strong>
					<span className="api-muted">{cookie.domain} · {cookie.path}{cookie.secure && ' · Secure'}{cookie.httpOnly && ' · HttpOnly'}</span>
					<button type="button" className="api-icon codicon codicon-trash" title="쿠키 삭제" aria-label={cookie.name + ' 삭제'}
						onClick={() => post({ type: 'apiSetCookies', remove: [cookie] })} />
				</div>
				<code>{cookie.value}</code>
			</div>)}
		</div> : <EmptyState compact>저장된 쿠키가 없습니다.</EmptyState>}
	</ApiPopup>;
}

export function CurlDialog({ onImport, onClose }: {
	onImport(imported: ImportedRequest): void; onClose(): void;
}) {
	const [text, setText] = useState('');
	const [problem, setProblem] = useState('');
	function load() {
		try { onImport(parseCurl(text.trim())); onClose(); }
		catch (error) { setProblem(errorMessage(error)); }
	}
	return <ApiPopup title="cURL 가져오기" icon="terminal" wide onClose={onClose} footer={<>
		<button type="button" className="btn btn-secondary" onClick={onClose}>취소</button>
		<button type="button" className="btn btn-primary" disabled={!text.trim()} onClick={load}>가져오기</button>
	</>}>
		<label className="api-test-label" htmlFor="api-curl-import">Bash 또는 Windows cmd의 cURL 명령</label>
		<textarea id="api-curl-import" className="api-test-code" value={text} spellCheck={false}
			placeholder="curl https://example.com/api" onChange={event => setText(event.target.value)} />
		{problem && <div className="api-test-error" role="alert">{problem}</div>}
	</ApiPopup>;
}

export function SaveRequestDialog({ title, onSave, onClose }: {
	title: string; onSave(scope: ApiScope, name: string): void; onClose(): void;
}) {
	const [name, setName] = useState(title);
	const [scope, setScope] = useState<ApiScope>('saved');
	return <ApiPopup title="요청 저장" icon="save" onClose={onClose} footer={<>
		<button type="button" className="btn btn-secondary" onClick={onClose}>취소</button>
		<button type="button" className="btn btn-primary" disabled={!name.trim()} onClick={() => { onSave(scope, name.trim()); onClose(); }}>저장</button>
	</>}>
		<div className="api-test-row api-test-env-tools">
			<label>이름 <input value={name} onChange={event => setName(event.target.value)} /></label>
			<label>저장 위치 <select value={scope} onChange={event => setScope(event.target.value as ApiScope)}>
				<option value="saved">화면 API</option><option value="shared">공용 API</option>
			</select></label>
		</div>
	</ApiPopup>;
}
