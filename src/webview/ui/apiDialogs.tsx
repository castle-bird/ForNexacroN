// API 탭 창: 환경 변수, 쿠키, cURL. API 탭 안에 그려 다른 탭으로 옮기면 함께 숨는다
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import type { ApiConfig, ApiCookie, ApiEnvironment } from '../../core/apiTest';
import { parseCookieString, readCookies } from '../../core/apiCookies';
import { post } from '../host';
import { notify } from '../store';
import { ApiIcon, KeyValueTable } from './apiControls';
import { EmptyState } from './emptyState';

/** 열리면 포커스를 받고 닫히면 열기 전 자리로 돌려준다. Esc는 API 탭(testPane)이 받아 닫는다 */
function PopFrame({ title, icon, wide, onClose, children, foot }: {
	title: string; icon: string; wide?: boolean; onClose(): void; children: ReactNode; foot: ReactNode;
}) {
	const frame = useRef<HTMLDivElement>(null);
	const [opener] = useState(() => document.activeElement);
	useEffect(() => {
		const pop = frame.current;
		if (!pop?.contains(document.activeElement)) { pop?.focus(); }
		return () => {
			// 닫으면서 다른 입력칸으로 옮긴 포커스는 그대로 둔다
			if (opener instanceof HTMLElement && document.activeElement === document.body) { opener.focus(); }
		};
	}, [opener]);
	return <div ref={frame} className={clsx('api-test-pop', { wide })} role="dialog" aria-label={title} tabIndex={-1}>
		<header className="api-test-pop-head"><ApiIcon name={icon} /><span className="api-test-pop-title">{title}</span>
			<button type="button" className="icon codicon codicon-close" title="닫기 (Esc)" aria-label="닫기" onClick={onClose} /></header>
		<div className="api-test-pop-body">{children}</div>
		<footer className="api-test-pop-foot">{foot}</footer>
	</div>;
}

const unique = (names: string[]) => new Set(names).size === names.length;

export function EnvPop({ config, onSave, onClose }: { config: ApiConfig; onSave(config: ApiConfig): void; onClose(): void }) {
	const [draft, setDraft] = useState(config);
	const [timeout, setTimeoutText] = useState(() => String(config.timeoutMs / 1000));
	const [at, setAt] = useState(() => Math.max(0, config.environments.findIndex(env => env.name === config.active)));
	const { environments } = draft, env = environments[at];
	const seconds = timeout.trim() ? Number(timeout) : NaN;
	const names = environments.map(({ name }) => name.trim());
	const keysOf = ({ variables }: ApiEnvironment) => variables.map(({ key }) => key.trim()).filter(Boolean);
	const problem = names.includes('') ? '환경 이름을 입력해 주세요.' : !unique(names) ? '환경 이름이 겹칩니다.'
		: !environments.every(item => unique(keysOf(item))) ? '같은 환경에 이름이 겹치는 변수가 있습니다.'
			: !(seconds >= 1 && seconds <= 600) ? '타임아웃은 1~600초로 입력해 주세요.' : undefined;
	const setEnv = (part: Partial<ApiEnvironment>) => setDraft({
		...draft, active: part.name !== undefined && draft.active === env.name ? part.name : draft.active,
		environments: environments.map((item, index) => index === at ? { ...item, ...part } : item),
	});
	const setVariable = (index: number, part: Partial<ApiEnvironment['variables'][number]>) =>
		setEnv({ variables: env.variables.map((variable, i) => i === index ? { ...variable, ...part } : variable) });
	const add = () => {
		let n = environments.length + 1;
		while (names.includes(`env${n}`)) { n++; }
		setDraft({ ...draft, environments: [...environments, { name: `env${n}`, variables: env.variables.map(variable => ({ ...variable, value: '' })), headers: [] }] });
		setAt(environments.length);
	};
	const remove = () => {
		const rest = environments.filter((_, index) => index !== at);
		setDraft({ ...draft, environments: rest, active: draft.active === env.name ? rest[0].name : draft.active });
		setAt(0);
	};
	const save = () => onSave({
		active: draft.active.trim(), timeoutMs: Math.round(seconds * 1000),
		environments: environments.map(item => ({
			...item, name: item.name.trim(), variables: item.variables.map(variable => ({ ...variable, key: variable.key.trim() })).filter(({ key }) => key),
		})),
	});
	return <PopFrame title="환경 변수 설정" icon="symbol-variable" onClose={onClose} foot={<>
		{problem && <span className="api-test-error" role="alert">{problem}</span>}
		<span className="api-test-spacer" />
		<button type="button" className="btn btn-secondary" onClick={onClose}>취소</button>
		<button type="button" className="btn btn-primary" disabled={!!problem} onClick={save}>저장</button>
	</>}>
		<div className="api-test-row">
			<select value={at} aria-label="편집할 환경" onChange={event => setAt(Number(event.target.value))}>
				{environments.map(({ name }, index) => <option key={index} value={index}>{name || '(이름 없음)'}</option>)}
			</select>
			<input value={env.name} aria-label="환경 이름" placeholder="환경 이름" spellCheck={false} onChange={event => setEnv({ name: event.target.value })} />
			<button type="button" className="btn-icon codicon codicon-add" title="환경 추가(현재 환경의 변수 이름 복사)" aria-label="환경 추가" onClick={add} />
			<button type="button" className="btn-icon codicon codicon-trash" title="이 환경 삭제" aria-label="환경 삭제" disabled={environments.length < 2} onClick={remove} />
		</div>
		<h4 className="api-test-label">환경 변수 <span className="api-test-item-sub">URL·헤더·본문에서 {'{{변수명}}'}으로 사용합니다. 자물쇠를 켜면 값을 가립니다.</span></h4>
		<div className="api-test-kv">
			{env.variables.map(({ key, value, secret }, index) => <div key={index} className="api-test-kv-row">
				<input value={key} placeholder="이름 (예: baseUrl)" aria-label="변수 이름" spellCheck={false} onChange={event => setVariable(index, { key: event.target.value })} />
				<input value={value} type={secret ? 'password' : 'text'} placeholder="값" aria-label="변수 값" autoComplete="off" spellCheck={false}
					readOnly={/[\r\n]/.test(value)} onChange={event => setVariable(index, { value: event.target.value })} />
				<button type="button" className={clsx('icon codicon', secret ? 'codicon-lock active' : 'codicon-unlock')} aria-pressed={!!secret} aria-label="비밀 값"
					title={secret ? '값을 가립니다.' : '누르면 값을 가립니다.'} onClick={() => setVariable(index, { secret: !secret || undefined })} />
				<button type="button" className="icon codicon codicon-trash" title="변수 삭제" aria-label="변수 삭제"
					onClick={() => setEnv({ variables: env.variables.filter((_, i) => i !== index) })} />
			</div>)}
			<button type="button" className="api-test-add" onClick={() => setEnv({ variables: [...env.variables, { key: '', value: '' }] })}><ApiIcon name="add" />변수 추가</button>
		</div>
		<h4 className="api-test-label">공통 헤더 <span className="api-test-item-sub">이 환경의 모든 요청에 자동으로 포함됩니다.</span></h4>
		<KeyValueTable rows={env.headers} toggle onChange={headers => setEnv({ headers })} keyHint="헤더 이름" addLabel="공통 헤더 추가" />
		<label className="api-test-row api-test-label" title="응답이 이 시간 안에 끝나지 않으면 요청을 중단합니다.">타임아웃(초)
			<input type="number" min={1} max={600} step={1} value={timeout} aria-label="타임아웃(초)" onChange={event => setTimeoutText(event.target.value)} /></label>
	</PopFrame>;
}

/** 저장된 쿠키 하나. 값은 Enter나 포커스 이동으로 저장하고 Esc로 되돌린다 */
function CookieRow({ cookie }: { cookie: ApiCookie }) {
	const [draft, setDraft] = useState<string>();
	const { name, value, domain, path, hostOnly, secure, httpOnly, expires } = cookie;
	const meta = [`${hostOnly ? '' : '.'}${domain}${path}`, secure && 'Secure', httpOnly && 'HttpOnly',
		expires === undefined ? '세션' : new Date(expires).toLocaleString('ko-KR')].filter(Boolean).join(' · ');
	return <div className="api-test-jar-item">
		<div className="api-test-jar-head">
			<span className="api-test-jar-name" title={name}>{name}</span>
			<span className="api-test-item-sub api-test-jar-meta" title={meta}>{meta}</span>
			<button type="button" className="icon codicon codicon-trash" title="쿠키 삭제" aria-label={`${name} 삭제`} onClick={() => post({ type: 'apiSetCookies', remove: [cookie] })} />
		</div>
		<input value={draft ?? value} aria-label={`${name} 값`} title={value} spellCheck={false} onChange={event => setDraft(event.target.value)}
			onBlur={() => {
				setDraft(undefined);
				if (draft === undefined || draft === value) { return; }
				const add = readCookies([{ ...cookie, value: draft }]);
				if (add.length) { post({ type: 'apiSetCookies', add }); } else { notify('쿠키 값을 확인해 주세요.', true); }
			}}
			onKeyDown={event => {
				if (event.nativeEvent.isComposing) { return; }
				if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
				if (event.key === 'Escape' && draft !== undefined) { event.stopPropagation(); setDraft(undefined); }
			}} />
	</div>;
}

export function CookiePop({ cookies, url, onClose }: { cookies: ApiCookie[]; url: string; onClose(): void }) {
	const [form, setForm] = useState(() => ({ name: '', value: '', domain: URL.canParse(url) ? new URL(url).hostname : '', path: '/' }));
	const [raw, setRaw] = useState('');
	const host = form.domain.trim().replace(/^\./, '');
	const field = (key: keyof typeof form, placeholder: string, label: string) => <input value={form[key]} placeholder={placeholder} aria-label={label}
		spellCheck={false} onChange={event => setForm({ ...form, [key]: event.target.value })} />;
	const addOne = () => {
		if (!form.name.trim() || !host) { notify('쿠키 이름과 도메인을 입력해 주세요.', true); return; }
		const add = readCookies([{ name: form.name.trim(), value: form.value, domain: host.toLowerCase(), path: form.path.trim(), hostOnly: !form.domain.trim().startsWith('.') }]);
		if (!add.length) { notify('쿠키 이름·값·도메인을 확인해 주세요.', true); return; }
		post({ type: 'apiSetCookies', add });
		setForm({ ...form, name: '', value: '' });
	};
	const addRaw = () => {
		const add = parseCookieString(raw, `http://${host || 'localhost'}/`);
		if (!add.length) { notify('이름=값 형태의 쿠키를 찾지 못했습니다.', true); return; }
		post({ type: 'apiSetCookies', add });
		setRaw('');
		notify(`쿠키 ${add.length}개를 추가했습니다.`);
	};
	return <PopFrame title={`쿠키 관리 (${cookies.length})`} icon="key" wide onClose={onClose} foot={<>
		<span className="api-test-item-sub">모든 화면의 API 탭이 공유하며 VS Code를 닫으면 초기화됩니다.</span>
		<span className="api-test-spacer" />
		<button type="button" className="btn btn-secondary" disabled={!cookies.length} onClick={event => {
			// 비우면 이 버튼이 꺼지면서 포커스를 잃어 Esc로 창을 닫지 못한다
			event.currentTarget.closest<HTMLElement>('.api-test-pop')?.focus();
			post({ type: 'apiSetCookies', clear: true });
		}}><ApiIcon name="clear-all" />전체 비우기</button>
	</>}>
		{cookies.length ? <div className="api-test-jar">{cookies.map(cookie => <CookieRow key={JSON.stringify([cookie.domain, cookie.path, cookie.name])} cookie={cookie} />)}</div>
			: <EmptyState compact icon="info">저장된 쿠키가 없습니다. 로그인 요청을 보내면 받은 쿠키가 여기에 자동으로 저장됩니다.</EmptyState>}
		<h4 className="api-test-label">쿠키 직접 추가</h4>
		<form className="api-test-row api-test-cookie-form" onSubmit={event => { event.preventDefault(); addOne(); }}>
			{field('name', '이름', '쿠키 이름')}{field('value', '값', '쿠키 값')}
			{field('domain', '도메인 (.으로 시작하면 하위 도메인 포함)', '쿠키 도메인')}{field('path', '경로', '쿠키 경로')}
			<button type="submit" className="btn btn-secondary">추가</button>
		</form>
		<textarea className="api-test-code short" value={raw} spellCheck={false} aria-label="Cookie 문자열"
			placeholder="브라우저에서 복사한 Cookie 문자열 붙여 넣기 (예: JSESSIONID=abc; theme=dark)" onChange={event => setRaw(event.target.value)} />
		<div className="api-test-row"><span className="api-test-spacer" />
			<button type="button" className="btn btn-secondary" disabled={!raw.trim()} onClick={addRaw}>문자열로 쿠키 추가</button></div>
	</PopFrame>;
}

export function CurlImportPop({ onImport, onClose }: { onImport(text: string): void; onClose(): void }) {
	const [text, setText] = useState('');
	return <PopFrame title="cURL 가져오기" icon="terminal" onClose={onClose} foot={<>
		<span className="api-test-item-sub">Chrome 개발자 도구 &gt; Network &gt; Copy as cURL (bash·cmd) 지원</span>
		<span className="api-test-spacer" />
		<button type="button" className="btn btn-secondary" onClick={onClose}>취소</button>
		<button type="button" className="btn btn-primary" disabled={!text.trim()} onClick={() => onImport(text)}>가져오기</button>
	</>}>
		<textarea className="api-test-code" value={text} autoFocus spellCheck={false} aria-label="cURL 명령"
			placeholder={'curl \'http://localhost:8080/api/login.do\' \\\n  -H \'Content-Type: application/json\' \\\n  --data-raw \'{"id":"user"}\''}
			onChange={event => setText(event.target.value)} />
	</PopFrame>;
}
