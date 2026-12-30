import { useMemo, useState } from 'react';
import { formatBytes, prettyBody, type ApiResponse } from '../../core/apiTest';
import { detectNexacroFormat, nexacroErrorInfo, type NexacroPayload } from '../../core/nexacroData';
import { prettySsv } from '../../core/ssv';
import { errorMessage } from '../../core/errors';
import { post } from '../host';
import { notify } from '../store';
import { ApiCodeEditor, type ApiCodeLang } from './apiCodeEditor';
import { ApiDatasetEditor, decodeDatasetBody } from './apiDatasetEditor';
import { ApiIcon, ApiTabs } from './apiRequestPane';
import { EmptyState } from './emptyState';
import { Segmented } from './segmented';

export type ApiResult = { response?: ApiResponse; error?: string };
type ResponseTab = 'Dataset' | 'Body' | 'Headers' | 'Set-Cookie';
const logicalIcons = { ok: 'pass', warn: 'warning', error: 'error' };
export const statusClass = (status: number) => `s${Math.floor(status / 100)}xx`;

function readResponse(response: ApiResponse, contentType: string) {
	if (response.binary) { return {}; }
	const format = detectNexacroFormat(response.body, contentType);
	if (!format) { return {}; }
	try { return { payload: decodeDatasetBody(format, response.body), format }; }
	catch (error) { return { problem: errorMessage(error), format }; }
}

function LogicalStatus({ payload }: { payload: NexacroPayload }) {
	const { code, message, level, explicit } = nexacroErrorInfo(payload);
	return <span className={`api-logical ${level}`} title={explicit ? message : undefined}>
		<ApiIcon name={logicalIcons[level]} />ErrorCode: {code}
		{message && level !== 'ok' && <span> · {message}</span>}
	</span>;
}

function ResponseBody({ response, contentType, ssv, pretty, onPretty }: {
	response: ApiResponse; contentType: string; ssv: boolean; pretty: boolean; onPretty(pretty: boolean): void;
}) {
	const body = useMemo(() => {
		if (!pretty || !response.body) { return response.body; }
		return ssv ? prettySsv(response.body) : prettyBody(response.body, contentType);
	}, [pretty, response.body, contentType, ssv]);
	const lang: ApiCodeLang = ssv ? 'ssv' : /json/i.test(contentType) || /^\s*[[{]/.test(body) ? 'json'
		: /xml|html/i.test(contentType) || /^\s*</.test(body) ? 'xml' : 'raw';
	if (response.binary || !response.body) {
		return <EmptyState compact>{response.binary ? '바이너리 응답' : '응답 본문이 비어 있습니다.'}</EmptyState>;
	}
	const prettyLabel = ssv ? 'SSV 보기' : 'Pretty';
	return <div className="api-test-res-body">
		<Segmented aria-label="본문 표시" value={pretty ? prettyLabel : 'Raw'} options={[prettyLabel, 'Raw']}
			onChange={value => onPretty(value !== 'Raw')} />
		<ApiCodeEditor value={body} lang={pretty && ssv ? 'raw' : lang} readOnly ariaLabel="응답 본문" />
	</div>;
}

function ResponseContent({ response }: { response: ApiResponse }) {
	const contentType = response.headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '';
	const { payload, problem, format } = useMemo(() => readResponse(response, contentType), [response, contentType]);
	const [selected, setTab] = useState<ResponseTab>();
	const [pretty, setPretty] = useState(true);
	const tab = selected ?? (format ? 'Dataset' : 'Body');
	const tabs: Array<[ResponseTab, number?]> = [
		...(format ? [['Dataset', payload?.datasets.length] as [ResponseTab, number?]] : []),
		['Body'], ['Headers', response.headers.length], ['Set-Cookie', response.setCookies.length],
	];
	const fullFile = response.fullFile;
	return <>
		<div className="api-test-res-head">
			<span className={`api-test-status ${statusClass(response.status)}`} title={response.url}>
				{response.status} {response.statusText}
			</span>
			<span className="api-test-meta">{Math.round(response.timeMs)} ms</span>
			<span className="api-test-meta">{formatBytes(response.size)}</span>
			{response.redirects > 0 && <span className="api-test-meta">리디렉션 {response.redirects}회</span>}
			{payload && <LogicalStatus payload={payload} />}
			<span className="api-test-spacer" />
			<button type="button" className="api-ghost" disabled={!response.body} onClick={() => {
				void Promise.resolve().then(() => navigator.clipboard.writeText(response.body)).then(
					() => notify('응답 본문을 복사했습니다.'),
					error => notify('응답 본문을 복사하지 못했습니다. ' + errorMessage(error), true),
				);
			}}><ApiIcon name="copy" />본문 복사</button>
		</div>
		{response.binary && <div className="api-test-warn" role="status">
			<ApiIcon name="warning" />압축/바이너리(nDataType=1) 형식은 현재 지원하지 않습니다. ({formatBytes(response.size)})
		</div>}
		{response.truncated && <div className="api-test-warn" role="status">
			<ApiIcon name="info" />{response.binary ? '응답이 20 MB를 초과했습니다.' : '응답 앞부분 20 MB를 표시합니다.'}
			{fullFile && <button type="button" className="api-test-link" onClick={() => post({ type: 'apiOpenFull', path: fullFile })}>
				전체 응답 파일로 열기
			</button>}
		</div>}
		<ApiTabs<ResponseTab> label="응답 보기" tabs={tabs} value={tab} onChange={setTab}>
			{tab === 'Dataset' && <ApiDatasetEditor payload={payload} problem={problem} onRaw={() => { setPretty(false); setTab('Body'); }} />}
			{tab === 'Body' && <ResponseBody response={response} contentType={contentType} ssv={format === 'ssv'}
				pretty={pretty} onPretty={setPretty} />}
			{tab === 'Headers' && (response.headers.length ? <div className="api-table-scroll">
				<table className="api-test-table api-response-headers"><tbody>{response.headers.map(([name, value], index) => (
					<tr key={index}><th scope="row">{name}</th><td>{value}</td></tr>
				))}</tbody></table>
			</div> : <EmptyState compact>응답 헤더가 없습니다.</EmptyState>)}
			{tab === 'Set-Cookie' && (response.setCookies.length ? <div className="api-test-jar">
				{response.setCookies.map(({ header, url }, index) => <div className="api-test-jar-item" key={index}>
					<code>{header}</code><span className="api-muted">{url}</span>
				</div>)}
			</div> : <EmptyState compact>받은 쿠키가 없습니다.</EmptyState>)}
		</ApiTabs>
	</>;
}

export function ApiResponsePane({ result, pending, cancelled, responseId }: {
	result?: ApiResult; pending: boolean; cancelled: boolean; responseId?: number;
}) {
	return <section className="api-card api-test-response" aria-label="API 응답">
		{result?.response ? <ResponseContent key={responseId} response={result.response} /> : <div className="api-test-res-empty">
			{pending ? <EmptyState kind="loading">응답을 기다리는 중입니다.</EmptyState>
				: result?.error ? <div className="api-test-error" role="alert"><ApiIcon name="error" />{result.error}</div>
				: <EmptyState>{cancelled ? '요청을 취소했습니다.' : '요청을 보내면 여기에 응답이 표시됩니다.'}</EmptyState>}
		</div>}
	</section>;
}
