import { useId, useMemo, useState, type ReactNode, type RefObject } from 'react';
import {
	API_METHODS, BODY_MODES, activeEnv, prettyJson, prettyXml, queryParams, resolveRequest, withParams,
	type ApiConfig, type ApiCookie, type ApiRequest, type BodyMode, type KeyValue,
} from '../../core/apiTest';
import { cookieHeader, matchCookies } from '../../core/apiCookies';
import { convertRequestBodyFormat, insertDatasetIntoRequest } from '../../core/apiDrafts';
import { prettySsv } from '../../core/ssv';
import { errorMessage } from '../../core/errors';
import type { NexacroDataset, NexacroPayload } from '../../core/nexacroData';
import { notify } from '../store';
import { ApiCodeEditor, type ApiCodeLang } from './apiCodeEditor';
import { ApiDatasetEditor, assertXmlBody, decodeDatasetBody, encodeDatasetBody, isDatasetMode } from './apiDatasetEditor';
import { EmptyState } from './emptyState';

const BODY_LABELS: Record<BodyMode, string> = {
	none: '없음', ssv: 'SSV', 'platform-xml': 'Platform XML', 'nexacro-json': 'Nexacro JSON',
	json: 'JSON', xml: 'XML', form: 'Form', raw: 'Raw',
};
type RequestTab = 'Dataset' | 'Body' | 'Params' | 'Headers' | 'Cookies';
const defaultTab = (mode: BodyMode): RequestTab => isDatasetMode(mode) ? 'Dataset' : mode === 'none' ? 'Params' : 'Body';
const bodyLang = (mode: BodyMode): ApiCodeLang => mode === 'platform-xml' ? 'xml' : mode === 'nexacro-json' ? 'json'
	: mode === 'json' || mode === 'xml' || mode === 'ssv' ? mode : 'raw';

export function ApiIcon({ name }: { name: string }) {
	return <span className={`codicon codicon-${name}`} aria-hidden="true" />;
}

export function ApiTabs<T extends string>({ label, tabs, value, onChange, tools, children }: {
	label: string; tabs: ReadonlyArray<readonly [T, number?]>; value: T; onChange(tab: T): void; tools?: ReactNode; children: ReactNode;
}) {
	const id = useId();
	return <>
		<div className="api-test-row">
			<div className="api-test-tablist" role="tablist" aria-label={label} onKeyDown={event => {
				const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
				if (!by && event.key !== 'Home' && event.key !== 'End') { return; }
				event.preventDefault();
				const current = tabs.findIndex(([tab]) => tab === value);
				const at = by ? (current + by + tabs.length) % tabs.length : event.key === 'Home' ? 0 : tabs.length - 1;
				onChange(tabs[at][0]);
				event.currentTarget.querySelectorAll('button')[at]?.focus();
			}}>
				{tabs.map(([tab, count]) => <button key={tab} type="button" id={id + tab} role="tab" aria-controls={id + '-panel'}
					aria-selected={tab === value} className={tab === value ? 'active' : ''} tabIndex={tab === value ? 0 : -1}
					onClick={() => onChange(tab)}>{tab}{!!count && <span className="api-test-tab-count">{count}</span>}</button>)}
			</div>
			{tools}
		</div>
		<div className="api-test-tab-body" role="tabpanel" id={id + '-panel'} aria-labelledby={id + value}>{children}</div>
	</>;
}

export function ApiKeyValueTable<T extends KeyValue>({ rows, onChange, add, toggle, keyHint = '이름', valueHint = '값', addLabel }: {
	rows: T[]; onChange(rows: T[]): void; add(): T; toggle?: boolean; keyHint?: string; valueHint?: string; addLabel: string;
}) {
	return <div className="api-test-kv">
		{rows.map((row, index) => {
			const update = (patch: Partial<T>) => onChange(rows.map((r, i) => i === index ? { ...r, ...patch } : r));
			return <div className={`api-test-kv-row${row.enabled ? '' : ' off'}`} key={index}>
				{toggle && <input type="checkbox" aria-label={`${index + 1}행 사용`} checked={row.enabled}
					onChange={e => update({ enabled: e.target.checked } as Partial<T>)} />}
				<input aria-label={`${index + 1}행 ${keyHint}`} placeholder={keyHint} value={row.key} spellCheck={false}
					onChange={e => update({ key: e.target.value } as Partial<T>)} />
				<input aria-label={`${index + 1}행 ${valueHint}`} placeholder={valueHint} value={row.value} spellCheck={false}
					readOnly={/[\r\n]/.test(row.value)} onChange={e => update({ value: e.target.value } as Partial<T>)} />
				<button type="button" className="api-icon codicon codicon-trash" aria-label={`${index + 1}행 삭제`}
					title="행 삭제" onClick={() => onChange(rows.filter((_, i) => i !== index))} />
			</div>;
		})}
		<button type="button" className="api-test-add" onClick={() => onChange([...rows, add()])}>
			<ApiIcon name="add" />{addLabel}
		</button>
	</div>;
}

export const emptyField = (): KeyValue => ({ key: '', value: '', enabled: true });

function datasetModel(mode: BodyMode, body: string): { payload?: NexacroPayload; problem?: string } {
	if (!isDatasetMode(mode)) { return {}; }
	try { return { payload: decodeDatasetBody(mode, body, true) }; }
	catch (error) { return { problem: errorMessage(error) }; }
}

export function ApiRequestPane({ req, title, kind, config, cookies, datasets, urlInput, sending, saveReady, tlsError,
	onPatch, onSend, onCancel, onSave, onEnv, onCookies,
}: {
	req: ApiRequest; title: string; kind?: string; config?: ApiConfig; cookies: ApiCookie[]; datasets: NexacroDataset[];
	urlInput: RefObject<HTMLInputElement | null>; sending: boolean; saveReady: boolean; tlsError?: boolean;
	onPatch(patch: Partial<ApiRequest>): void; onSend(): void; onCancel(): void; onSave(): void; onEnv(name: string): void; onCookies(): void;
}) {
	const [chosen, setTab] = useState<RequestTab>();
	const [ssvPretty, setSsvPretty] = useState(false);
	const { bodyMode, body } = req;
	const hasDataset = isDatasetMode(bodyMode);
	const tab = chosen && (chosen !== 'Dataset' || hasDataset) ? chosen : defaultTab(bodyMode);
	const lang = bodyLang(bodyMode);
	const model = useMemo(() => datasetModel(bodyMode, body), [bodyMode, body]);
	const env = activeEnv(config);
	const { url, headers, cookie, missing } = useMemo(() => resolveRequest(req, env), [req, env]);
	const params = queryParams(req.url);
	const matched = matchCookies(cookies, url, Date.now());
	const explicit = cookie || headers.find(([name]) => name.toLowerCase() === 'cookie')?.[1];
	const tabs: Array<[RequestTab, number?]> = [
		...(hasDataset ? [['Dataset', model.payload?.datasets.length] as [RequestTab, number?]] : []),
		['Body'], ['Params', params.length], ['Headers', req.headers.filter(h => h.enabled && h.key.trim()).length], ['Cookies', matched.length],
	];

	function switchMode(mode: BodyMode) {
		if (mode === bodyMode) { return; }
		try {
			if (hasDataset && isDatasetMode(mode) && model.problem) { throw new Error(model.problem); }
			onPatch(convertRequestBodyFormat(req, mode));
			setSsvPretty(false);
			setTab(isDatasetMode(mode) ? 'Dataset' : 'Body');
		} catch (error) {
			setTab('Body');
			notify('본문 형식을 바꾸지 못했습니다. ' + errorMessage(error), true);
		}
	}

	function insert(selected?: (id: string) => void) {
		if (!datasets.length) { return null; }
		return <select aria-label="화면 Dataset 넣기" value="" onChange={event => {
			const dataset = datasets.find(ds => ds.id === event.target.value);
			if (!dataset) { return; }
			try {
				if (hasDataset && model.problem) { throw new Error(model.problem); }
				if (body.trim() && bodyMode === 'xml') { assertXmlBody(body); }
				if (body.trim() && bodyMode === 'json') {
					const value: unknown = JSON.parse(body);
					if (!value || typeof value !== 'object' || Array.isArray(value)) { throw new Error('JSON 본문은 객체여야 합니다.'); }
				}
				if (body.trim() && bodyMode === 'raw') { throw new Error('먼저 Dataset을 넣을 본문 형식을 선택해 주세요.'); }
				onPatch(insertDatasetIntoRequest(req, dataset));
				selected?.(dataset.id);
			} catch (error) { notify('Dataset을 넣지 못했습니다. ' + errorMessage(error), true); }
		}}>
			<option value="" disabled>화면 Dataset 넣기</option>
			{datasets.map((ds, index) => <option value={ds.id} key={index}>{ds.id}</option>)}
		</select>;
	}

	function format() {
		try {
			if (lang === 'xml' && body.trim()) { assertXmlBody(body); }
			onPatch({ body: lang === 'xml' ? prettyXml(body) : prettyJson(body) });
		} catch (error) { notify('본문을 정렬하지 못했습니다. ' + errorMessage(error), true); }
	}

	const bodyTools = (tab === 'Dataset' || tab === 'Body') && <div className="api-test-row api-body-tools">
		<select aria-label="본문 형식" value={bodyMode} onChange={event => switchMode(event.target.value as BodyMode)}>
			{BODY_MODES.map(mode => <option value={mode} key={mode}>{BODY_LABELS[mode]}</option>)}
		</select>
		{tab === 'Body' && <>
			{insert()}
			{(lang === 'json' || lang === 'xml') && <button type="button" className="api-ghost" disabled={!body.trim()} onClick={format}>
				<ApiIcon name="symbol-structure" />정렬
			</button>}
			{lang === 'ssv' && <button type="button" className="api-ghost" aria-pressed={ssvPretty}
				onClick={() => setSsvPretty(!ssvPretty)}><ApiIcon name="eye" />{ssvPretty ? 'Raw Body' : 'SSV 보기 변환'}</button>}
		</>}
	</div>;

	return <section className="api-card api-test-request" aria-label="API 요청">
		<div className="api-card-head">
			<h2 className="api-card-title" title={title}>{title}</h2>
			{kind && <span className="api-kind">{kind}</span>}
			<span className="api-test-spacer" />
			<select className="api-env-select" aria-label="활성 환경" title="활성 환경" value={config?.active ?? ''}
				disabled={!config} onChange={event => onEnv(event.target.value)}>
				{!config && <option value="">환경 불러오는 중</option>}
				{config?.environments.map(({ name }) => <option key={name}>{name}</option>)}
			</select>
			<button type="button" className="btn btn-secondary api-test-small" disabled={!saveReady} onClick={onSave}>
				<ApiIcon name="save" />저장
			</button>
		</div>
		<form className="api-bar" onSubmit={event => { event.preventDefault(); if (!sending) { onSend(); } }}>
			<select className={`api-bar-method ${req.method.toLowerCase()}`} aria-label="HTTP 메서드" value={req.method}
				onChange={event => onPatch({ method: event.target.value })}>
				{(API_METHODS.includes(req.method) ? API_METHODS : [req.method, ...API_METHODS]).map(method => <option key={method}>{method}</option>)}
			</select>
			<input ref={urlInput} className="api-test-url" aria-label="요청 URL" placeholder="{{baseUrl}}/api" spellCheck={false}
				value={req.url} onChange={event => onPatch({ url: event.target.value })} />
			{sending
				? <button type="button" className="api-bar-send cancel" onClick={onCancel}><ApiIcon name="debug-stop" />취소</button>
				: <button type="submit" className="api-bar-send" disabled={!config || !req.url.trim() || !!missing.length}>
					<ApiIcon name="send" />전송
				</button>}
		</form>
		{!!missing.length && <div className="api-test-warn" role="status"><ApiIcon name="warning" />
			환경에 없는 변수 · {missing.map(key => '{{' + key + '}}').join(', ')}
		</div>}
		{(/^https:/i.test(url) || tlsError || req.insecure) && <label className={`api-tls${req.insecure ? ' warn' : ''}`}>
			<input type="checkbox" checked={!!req.insecure} onChange={event => onPatch({ insecure: event.target.checked })} />
			TLS 인증서 검증 건너뛰기
		</label>}
		<ApiTabs<RequestTab> label="요청 보기" tabs={tabs} value={tab} onChange={setTab} tools={bodyTools}>
			{tab === 'Dataset' && <ApiDatasetEditor {...model} insert={insert} onRaw={() => { setSsvPretty(false); setTab('Body'); }}
				onChange={payload => {
					try { onPatch({ body: encodeDatasetBody(payload) }); }
					catch (error) { notify('본문을 갱신하지 못했습니다. ' + errorMessage(error), true); }
				}} />}
			{tab === 'Body' && (bodyMode === 'none' ? <EmptyState compact>보낼 본문이 없습니다.</EmptyState>
				: bodyMode === 'form' ? <ApiKeyValueTable rows={req.form} onChange={form => onPatch({ form })}
					add={emptyField} addLabel="폼 항목 추가" toggle />
				: <ApiCodeEditor key={`${bodyMode}:${ssvPretty}`} value={ssvPretty && lang === 'ssv' ? prettySsv(body) : body}
					lang={lang} readOnly={ssvPretty && lang === 'ssv'} ariaLabel="요청 Raw Body" onChange={body => onPatch({ body })} />)}
			{tab === 'Params' && <ApiKeyValueTable rows={params} onChange={rows => onPatch({ url: withParams(req.url, rows) })}
				add={emptyField} addLabel="쿼리 파라미터 추가" />}
			{tab === 'Headers' && <>
				{!!env?.headers.some(h => h.enabled && h.key.trim()) && <p className="api-muted">활성 환경의 공통 헤더도 함께 전송됩니다.</p>}
				<ApiKeyValueTable rows={req.headers} onChange={headers => onPatch({ headers })} add={emptyField} addLabel="헤더 추가" toggle />
			</>}
			{tab === 'Cookies' && <div className="api-test-cookies">
				<label className="api-test-label" htmlFor="api-request-cookie">Cookie 헤더</label>
				<textarea id="api-request-cookie" rows={2} value={req.cookie} placeholder="name=value; other=value"
					onChange={event => onPatch({ cookie: event.target.value })} />
				<p className="api-muted">이 요청의 쿠키는 이름이 같은 저장소 쿠키보다 우선합니다.</p>
				{(matched.length > 0 || explicit) && <code className="api-test-cookie-line">{cookieHeader(cookies, url, Date.now(), explicit)}</code>}
				<button type="button" className="api-test-add" onClick={onCookies}><ApiIcon name="database" />쿠키 저장소 열기</button>
			</div>}
		</ApiTabs>
	</section>;
}
