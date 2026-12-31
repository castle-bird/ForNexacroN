import { applyEdits, modify } from 'jsonc-parser';
import { analyzeFormCalls, parseDatasetBindings } from './calls';
import { emptyRequest, withBodyMode, type ApiRequest, type BodyMode } from './apiTest';
import {
	dataObjectSources, decodeNexacroPayload, encodeNexacroPayload, extractFormDatasets, formScopes, xmlElements,
	type NexacroDataset, type NexacroFilter, type NexacroFormat, type NexacroParam, type NexacroPayload,
} from './nexacroData';
import { escapeWireXml } from './platformXml';
import type { DatasetSummary } from './protocol';
import type { TransactionWrapper } from './wrappers';

export { parseDatasetBindings };

export interface TransactionDraft {
	id: string;
	kind: 'transaction' | 'dataObject';
	method: string;
	rawUrl: string;
	inDatasets: ReturnType<typeof parseDatasetBindings>;
	outDatasets: ReturnType<typeof parseDatasetBindings>;
	callback?: string;
	async?: boolean;
	dataType?: number;
	compress?: boolean;
	dynamic?: Record<string, string>;
	warnings?: string[];
	request: ApiRequest;
}

export function parseTransactionArgs(spec: string): NexacroParam[] {
	return [...spec.matchAll(/(?:^|\s)([a-zA-Z_]\w*)\s*=(?:\s+(?!\w+\s*=))?('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|[^\s]*)/g)].map(([, id, token]) => {
		const quote = token[0];
		const value = quote && token.length >= 2 && /['"]/.test(quote) && token.endsWith(quote)
			? token.slice(1, -1).replace(/\\([\\'"])/g, '$1') : token;
		return { id, value };
	});
}

function joinUrl(base: string, path: string): string {
	return base.replace(/\/+$/, '') + '/' + path.replace(/^\/+/, '');
}

const absoluteHttp = (url: string) => /^https?:\/\//i.test(url);

export function resolveServiceUrl(rawUrl: string, serviceUrls?: Record<string, string>, formServiceUri?: string): string {
	const raw = rawUrl.trim();
	if (!raw || absoluteHttp(raw) || /^\{\{[^}]+\}\}/.test(raw)) { return raw; }
	const service = /^([^:/?#]+)::(.*)$/s.exec(raw);
	if (service) {
		const [, id, path] = service;
		const base = (serviceUrls && Object.hasOwn(serviceUrls, id) ? serviceUrls[id] : '').trim();
		if (!base) { return raw; }
		return joinUrl(absoluteHttp(base) ? base : joinUrl('{{baseUrl}}', base), path);
	}
	if (!formServiceUri || raw.startsWith('/')) { return joinUrl('{{baseUrl}}', raw); }
	const form = resolveServiceUrl(formServiceUri, serviceUrls);
	if (/^[^:/?#]+::/.test(form)) { return form.replace(/[^/:]*$/, '') + raw; }
	const origin = 'https://base.invalid';
	try {
		const url = new URL(raw, form.replace(/^\{\{\s*baseUrl\s*\}\}/, origin));
		return form.startsWith('{{') && url.origin === origin ? '{{baseUrl}}' + url.href.slice(origin.length) : url.href;
	} catch { return raw; }
}

function isNexacroMode(mode: BodyMode): mode is NexacroFormat {
	return mode === 'ssv' || mode === 'platform-xml' || mode === 'nexacro-json';
}

interface DraftOptions {
	wrappers?: readonly TransactionWrapper[];
	serviceUrls?: Record<string, string>;
	formServiceUri?: string;
	defaultFormat?: NexacroFormat;
	scopes?: ReturnType<typeof formScopes>;
	datasets?: readonly NexacroDataset[];
	globalDatasets?: readonly (DatasetSummary | NexacroDataset)[];
}

function requestInfo(method: string, url: string | undefined, dynamic: TransactionDraft['dynamic'], opts: DraftOptions, urlTemplate?: string) {
	const resolved = url || urlTemplate;
	const rawUrl = resolved || dynamic?.url || '';
	const filtered = urlTemplate && dynamic ? Object.fromEntries(Object.entries(dynamic).filter(([name]) => name !== 'url')) : dynamic;
	const warnings = Object.entries(filtered ?? {}).map(([name, expr]) => '동적 식을 확인해 주세요. ' + name + ' = ' + expr);
	const address = resolveServiceUrl(resolved ?? '', opts.serviceUrls, opts.formServiceUri);
	const unresolved = /^[^:/?#]+::/.test(address);
	if (unresolved) { warnings.push('서비스 경로를 찾지 못했습니다. ' + address); }
	if (!method && !filtered?.method) { warnings.push('요청 메서드를 입력해 주세요.'); }
	const request = { ...emptyRequest(), method, url: unresolved || !method ? '' : address };
	return { method, rawUrl, ...filtered && Object.keys(filtered).length && { dynamic: filtered }, warnings, request };
}

function postMode(body: string, contentType: string): BodyMode {
	if (/\bjson\b/i.test(contentType)) { return 'json'; }
	try { JSON.parse(body); return 'json'; } catch { return 'raw'; }
}

export function transactionDrafts(xfdlXml: string, script: string, opts: DraftOptions = {}): TransactionDraft[] {
	const { transactions, dataObjects } = analyzeFormCalls(script, opts.wrappers);
	const scopes = opts.scopes ?? formScopes(xfdlXml);
	const datasets = new Map((opts.datasets ?? extractFormDatasets(scopes)).map(ds => [ds.id, ds]));
	const globals = new Map(opts.globalDatasets?.map(ds => [ds.id, ds]));
	const used = new Set<string>();
	const uniqueId = (name: string) => {
		let id = name;
		for (let suffix = 2; used.has(id); suffix++) { id = name + ':' + suffix; }
		used.add(id);
		return id;
	};
	const drafts = transactions.map((tx): TransactionDraft => {
		const inDatasets = parseDatasetBindings(tx.inDatasets ?? '', 'in');
		const outDatasets = parseDatasetBindings(tx.outDatasets ?? '', 'out');
		const parameters = parseTransactionArgs(tx.arguments ?? '');
		const post = inDatasets.length || parameters.length || tx.dynamic?.inDatasets || tx.dynamic?.arguments;
		const info = requestInfo(post ? 'POST' : 'GET', tx.url, tx.dynamic, opts, tx.urlTemplate);
		const { request, warnings } = info;
		const { dataType, callback, async, compress } = tx;
		const formats: Partial<Record<number, NexacroFormat>> = { 0: 'platform-xml', 2: 'ssv', 3: 'nexacro-json' };
		const format = tx.dynamic?.dataType ? undefined : dataType === undefined ? opts.defaultFormat ?? 'platform-xml' : formats[dataType];
		if (post && !format) {
			warnings.push(dataType === 1 ? 'Binary(nDataType=1) 전송은 지원하지 않습니다.' : 'nDataType을 확인해 주세요.');
			request.url = '';
		} else if (post && format) {
			const filters: Record<string, NexacroFilter> = Object.create(null);
			const inputs = inDatasets.flatMap(({ localId, serverId, filter }): NexacroDataset[] => {
				const ds = datasets.get(localId) ?? globals.get(localId);
				if (!ds) { warnings.push('입력 Dataset을 찾지 못했습니다. ' + localId); return []; }
				filters[serverId] = filter && filter !== 'P' ? filter : 'N';
				if ('rows' in ds) { return [{ ...ds, id: serverId }]; }
				warnings.push('전역 Dataset의 열 이름만 확인했습니다. ' + localId);
				return [{ id: serverId, columns: ds.columns.map(id => ({ id, type: 'STRING' })), constColumns: [], rows: [] }];
			});
			Object.assign(request, withBodyMode(request, format));
			request.body = encodeNexacroPayload({ format, parameters, datasets: inputs }, { filters });
		}
		if (compress) { warnings.push('요청 압축은 적용되지 않습니다.'); }
		return { ...info, id: uniqueId(tx.svcId || tx.callee), kind: 'transaction', inDatasets, outDatasets, callback, async, dataType, compress };
	});
	for (const { objectId, url, call } of dataObjectSources(scopes, dataObjects)) {
		if (!url && !call) { continue; }
		const method = call?.kind === 'request' ? call.method?.trim().toUpperCase() ?? '' : 'GET';
		const info = requestInfo(method, url, call?.dynamic, opts, call?.urlTemplate);
		const { request } = info;
		request.headers = Object.entries(call?.httpheader ?? {}).map(([key, value]) => ({ key, value, enabled: true }));
		if (call?.postdata !== undefined || call?.dynamic?.postdata) {
			const type = request.headers.find(h => h.key.toLowerCase() === 'content-type')?.value ?? '';
			request.body = call.postdata ?? '';
			request.bodyMode = postMode(request.body, type);
		}
		drafts.push({ ...info, id: uniqueId(call?.svcId || objectId), kind: 'dataObject', async: call?.async, inDatasets: [], outDatasets: [] });
	}
	return drafts;
}

function insertXml(body: string, id: string, rows: NexacroDataset['rows']): string {
	const tag = /^[\p{L}_][\p{L}\p{N}_.-]*$/u;
	const named = (name: string, fallback: string) => tag.test(name) ? name : fallback;
	const dataset = named(id, 'dataset');
	const lines = ['  <' + dataset + '>'];
	for (const row of rows) {
		lines.push('    <row>');
		for (const [key, value] of Object.entries(row.values)) {
			const field = named(key, 'col');
			const attr = field === key ? '' : ' id="' + escapeWireXml(key) + '"';
			lines.push('      <' + field + attr + '>' + escapeWireXml(value ?? '') + '</' + field + '>');
		}
		lines.push('    </row>');
	}
	lines.push('  </' + dataset + '>');
	const root = xmlElements(body)[0];
	if (root && root.endIndex !== null) {
		const close = body.lastIndexOf('</', root.endIndex);
		if (close >= (root.startIndex ?? 0) && body.slice(close, root.endIndex + 1).match(/^<\/[^<>]+>$/)) {
			return body.slice(0, close).trimEnd() + '\n' + lines.join('\n') + '\n' + body.slice(close);
		}
		if (body.slice(root.endIndex - 1, root.endIndex + 1) === '/>') {
			return body.slice(0, root.endIndex - 1).trimEnd() + '>\n' + lines.join('\n') + '\n</' + root.name + '>'
				+ body.slice(root.endIndex + 1);
		}
	}
	return ['<data>', ...lines, '</data>'].join('\n');
}

export function insertDatasetIntoRequest(req: ApiRequest, ds: NexacroDataset, serverId?: string): Partial<ApiRequest> {
	const id = serverId ?? ds.id;
	const incoming = { ...ds, id };
	const { bodyMode, body } = req;
	if (isNexacroMode(bodyMode)) {
		const payload: NexacroPayload = body.trim()
			? decodeNexacroPayload(bodyMode, body) : { format: bodyMode, parameters: [], datasets: [] };
		const index = payload.datasets.findIndex(dataset => dataset.id === id);
		if (index < 0) { payload.datasets.push(incoming); }
		else { payload.datasets[index] = incoming; }
		return { body: encodeNexacroPayload(payload) };
	}
	if (bodyMode === 'form') {
		const existing = new Set(req.form.map(field => field.key));
		const fields = ds.columns.filter(col => !existing.has(col.id))
			.map(({ id }) => ({ key: id, value: ds.rows[0]?.values[id] ?? '', enabled: true }));
		return { form: [...req.form, ...fields] };
	}
	if (bodyMode === 'xml') { return { body: insertXml(body, id, ds.rows) }; }
	const mode = bodyMode === 'json' ? {} : withBodyMode(req, 'json');
	const rows = ds.rows.map(row => Object.fromEntries(ds.columns.map(col =>
		[col.id, Object.hasOwn(row.values, col.id) ? row.values[col.id] ?? '' : ''])));
	try {
		const parsed: unknown = JSON.parse(body);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			const edits = modify(body, [id], rows, { formattingOptions: { tabSize: 2, insertSpaces: true } });
			return { ...mode, body: applyEdits(body, edits) };
		}
	} catch { /* 새 JSON 요청 */ }
	return { ...mode, body: JSON.stringify({ [id]: rows }, null, 2) };
}

export function convertRequestBodyFormat(req: ApiRequest, targetMode: BodyMode): Partial<ApiRequest> {
	const mode = withBodyMode(req, targetMode);
	if (req.bodyMode === targetMode || !isNexacroMode(req.bodyMode) || !isNexacroMode(targetMode) || !req.body.trim()) {
		return mode;
	}
	const { parameters, datasets } = decodeNexacroPayload(req.bodyMode, req.body);
	return { ...mode, body: encodeNexacroPayload({ format: targetMode, parameters, datasets }) };
}
