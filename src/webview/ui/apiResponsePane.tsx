// API 탭 응답 카드: 상태, Nexacro ErrorCode, Body(Dataset·Pretty·Raw)·Headers·Cookies
import { useId, useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { MAX_BODY_BYTES, formatBytes, isTlsCertError, prettyBody, type ApiResponse } from '../../core/apiTest';
import { parseSetCookie } from '../../core/apiCookies';
import { detectNexacroFormat, isNexacroBinary, nexacroErrorInfo, type NexacroFormat, type NexacroPayload } from '../../core/nexacroData';
import { prettySsv } from '../../core/ssv';
import { errorMessage } from '../../core/errors';
import { post } from '../host';
import { notify } from '../store';
import { ApiCodeEditor, type ApiCodeLang } from './apiCodeEditor';
import { ApiIcon, TabStrip, statusClass } from './apiControls';
import { ApiDatasetEditor, decodeDatasetBody } from './apiDatasetEditor';
import type { useApiSession } from './apiSession';
import { EmptyState } from './emptyState';
import { Segmented } from './segmented';

type ResponseTab = 'Body' | 'Headers' | 'Cookies';
type BodyView = 'Dataset' | 'Pretty' | 'Raw';
const SSV_VIEW = 'SSV 보기';
const LOGICAL_ICONS = { ok: 'pass', warn: 'warning', error: 'error' };

interface Decoded { format?: NexacroFormat; payload?: NexacroPayload; problem?: string }

const headerOf = ({ headers }: ApiResponse, name: string) => headers.find(([key]) => key.toLowerCase() === name)?.[1] ?? '';

function decode(response: ApiResponse): Decoded {
	const format = response.binary ? undefined : detectNexacroFormat(response.body, headerOf(response, 'content-type'));
	if (!format) { return {}; }
	try { return { format, payload: decodeDatasetBody(format, response.body) }; } catch (error) { return { format, problem: errorMessage(error) }; }
}

/** HTTP 상태와 별개인 서버 처리 결과. ErrorCode가 없으면 Nexacro처럼 0으로 본다 */
function LogicalStatus({ payload }: { payload: NexacroPayload }) {
	const { code, message, level, explicit, serverMessage } = nexacroErrorInfo(payload);
	return <span className={clsx('api-logical', level)} title={explicit ? message : '응답에 ErrorCode가 없어 0으로 봅니다.'}>
		<ApiIcon name={LOGICAL_ICONS[level]} />{Number.isNaN(code) ? message : `ErrorCode: ${code}`}
		{!Number.isNaN(code) && serverMessage && <span className="api-logical-text">{serverMessage}</span>}
	</span>;
}

function BinaryNotice({ response }: { response: ApiResponse }) {
	const type = headerOf(response, 'content-type');
	const download = /^\s*attachment/i.test(headerOf(response, 'content-disposition'));
	return isNexacroBinary(type) && !download
		? <EmptyState icon="file-binary">압축/바이너리(nDataType=1) 형식은 현재 지원하지 않습니다. ({formatBytes(response.size)})</EmptyState>
		: <EmptyState icon="file-binary">글자가 아닌 응답({type || '형식 모름'})이라 본문을 표시하지 않습니다.</EmptyState>;
}

function ResponseBody({ response, decoded, view, onRaw }: { response: ApiResponse; decoded: Decoded; view: BodyView; onRaw(): void }) {
	const [selected, setSelected] = useState('');
	const { body, binary, truncated, fullFile } = response;
	const type = headerOf(response, 'content-type'), ssv = decoded.format === 'ssv';
	const text = useMemo(() => view === 'Pretty' ? ssv ? prettySsv(body) : prettyBody(body, type) : body, [view, body, ssv, type]);
	const lang: ApiCodeLang = ssv ? view === 'Pretty' ? 'raw' : 'ssv' : /json/i.test(type) || /^\s*[[{]/.test(body) ? 'json'
		: /xml|html/i.test(type) || /^\s*</.test(body) ? 'xml' : 'raw';
	return <div className="api-test-res-body">
		{truncated && <div className="api-test-warn"><ApiIcon name="warning" />
			<span>응답이 {formatBytes(MAX_BODY_BYTES)}를 넘어 {binary ? '전체를 받지 않았습니다.' : '앞부분만 표시합니다.'}</span>
			{fullFile && <button type="button" className="api-test-link" onClick={() => post({ type: 'apiOpenFull', path: fullFile })}>전체 응답 열기 ({formatBytes(response.size)})</button>}</div>}
		{!binary && decoded.problem && <div className="api-test-warn"><ApiIcon name="warning" />Dataset 표로 열 수 없습니다. {decoded.problem}</div>}
		{binary ? <BinaryNotice response={response} />
			: !body ? <EmptyState compact icon="info">응답 본문이 비어 있습니다.</EmptyState>
				: view === 'Dataset' ? <ApiDatasetEditor payload={decoded.payload} selected={selected} onSelect={setSelected} onRaw={onRaw} />
					: <ApiCodeEditor value={text} lang={lang} readOnly ariaLabel="응답 본문" />}
	</div>;
}

function ResponseHeaders({ headers, onSaveVariable }: { headers: ApiResponse['headers']; onSaveVariable(name: string, value: string): void }) {
	if (!headers.length) { return <EmptyState compact icon="info">응답 헤더가 없습니다.</EmptyState>; }
	return <table className="api-test-table"><tbody>{headers.map(([key, value], index) => {
		const name = key.replace(/\W+/g, '_');
		return <tr key={index}><th scope="row">{key}</th><td>{value}</td><td className="api-test-cell-action">
			<button type="button" className="icon codicon codicon-symbol-variable" title={`이 값을 {{${name}}} 환경 변수로 저장`}
				aria-label={`${key} 환경 변수로 저장`} onClick={() => onSaveVariable(name, value)} /></td></tr>;
	})}</tbody></table>;
}

function ResponseCookies({ setCookies }: Pick<ApiResponse, 'setCookies'>) {
	const now = Date.now();
	if (!setCookies.length) { return <EmptyState compact icon="info">응답에 Set-Cookie가 없습니다.</EmptyState>; }
	return <table className="api-test-table"><tbody>{setCookies.map(({ header, url }, index) => {
		const cookie = parseSetCookie(header, url, now);
		const expires = cookie?.expires === undefined ? '세션' : cookie.expires <= now ? '만료됨' : new Date(cookie.expires).toLocaleString('ko-KR');
		return <tr key={index}><th scope="row">{cookie?.name ?? '(무시됨)'}</th><td title={header}>{cookie ? cookie.value : header}</td>
			<td className="api-test-item-sub">{cookie && [cookie.domain + cookie.path, cookie.httpOnly && 'HttpOnly', cookie.secure && 'Secure', expires].filter(Boolean).join(' · ')}</td></tr>;
	})}</tbody></table>;
}

function copyBody(body: string) {
	void Promise.resolve().then(() => navigator.clipboard.writeText(body))
		.then(() => notify('응답 본문을 복사했습니다.'), () => notify('클립보드에 복사하지 못했습니다.', true));
}

export function ApiResponsePane({ api, canRetryInsecure, onRetryInsecure }: {
	api: ReturnType<typeof useApiSession>; canRetryInsecure: boolean; onRetryInsecure(): void;
}) {
	const { sending, result, cancelled } = api, response = result?.response, error = result?.error;
	const id = useId();
	const [tab, setTab] = useState<ResponseTab>('Body');
	// 고른 보기는 다음 응답에도 남는다. Dataset이 없는 응답에서만 Pretty로 보여 준다
	const [chosen, setView] = useState<BodyView>('Dataset');
	const decoded = useMemo<Decoded>(() => response ? decode(response) : {}, [response]);
	const view = chosen === 'Dataset' && !decoded.payload ? 'Pretty' : chosen;
	const pretty = decoded.format === 'ssv' ? SSV_VIEW : 'Pretty';
	return <section className="api-card api-test-response" aria-label="API 응답">
		<div className="api-test-res-head" role="status">
			<span className="api-card-title">응답</span>
			{sending ? <span className="api-test-pending"><ApiIcon name="loading codicon-modifier-spin" />기다리는 중…</span>
				: error ? <span className="api-test-error"><ApiIcon name="error" /><span>{error}</span>
					{isTlsCertError(error) && canRetryInsecure && <button type="button" className="api-ghost" onClick={onRetryInsecure}>SSL 검증 끄고 다시 보내기</button>}</span>
					: response && <>
						<span className={clsx('api-test-status', statusClass(response.status))} title={response.url}>{response.status} {response.statusText}</span>
						<span className="api-test-meta" title="걸린 시간">{Math.round(response.timeMs)} ms</span>
						<span className="api-test-meta" title="읽은 응답 크기">{response.truncated && !response.fullFile && '≥ '}{formatBytes(response.size)}</span>
						{response.redirects > 0 && <span className="api-test-meta" title={response.url}>리다이렉트 {response.redirects}회</span>}
						{decoded.payload && !response.truncated && <LogicalStatus payload={decoded.payload} />}
					</>}
		</div>
		{response ? <TabStrip<ResponseTab> id={`api-response-${id}`} label="응답 결과" value={tab} onChange={setTab}
			tabs={[['Body'], ['Headers', response.headers.length], ['Cookies', response.setCookies.length]]}
			end={tab === 'Body' && !response.binary && <>
				<Segmented value={view === 'Pretty' ? pretty : view} options={[...decoded.payload ? ['Dataset'] : [], pretty, 'Raw']} aria-label="본문 보기"
					onChange={value => setView(value === 'Dataset' || value === 'Raw' ? value : 'Pretty')} />
				<button type="button" className="icon codicon codicon-copy" title="응답 본문 복사" aria-label="응답 본문 복사" disabled={!response.body} onClick={() => copyBody(response.body)} />
			</>}>
			{tab === 'Body' && <ResponseBody response={response} decoded={decoded} view={view} onRaw={() => setView('Raw')} />}
			{tab === 'Headers' && <ResponseHeaders headers={response.headers} onSaveVariable={api.saveVariable} />}
			{tab === 'Cookies' && <ResponseCookies setCookies={response.setCookies} />}
		</TabStrip> : !sending && !error && <div className="api-test-res-empty">
			<EmptyState icon="play">{cancelled ? '요청을 취소했습니다.' : '보내기를 누르면 응답이 여기에 보입니다.'}</EmptyState></div>}
	</section>;
}
