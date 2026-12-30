import { applyEdits, modify } from 'jsonc-parser';
import { analyzeFormCalls, type TransactionWrapperConfig } from './calls';
import { emptyRequest, withBodyMode, type ApiRequest, type BodyMode } from './apiTest';
import {
	elementName, extractFormDatasets, formObjects, xmlElements, type NexacroDataset,
	type NexacroFilter, type NexacroFormat, type NexacroParam, type NexacroPayload,
} from './nexacroData';
import { decodeSsv, encodeSsv } from './ssv';
import { decodePlatformXml, encodePlatformXml, escapeWireXml } from './platformXml';
import { decodeNexacroJson, encodeNexacroJson } from './nexacroJson';

interface DatasetBinding { serverId: string; localId: string; filter?: NexacroFilter }

export interface TransactionDraft {
	id: string;
	kind: 'transaction' | 'dataObject';
	method: string;
	rawUrl: string;
	inDatasets: DatasetBinding[];
	outDatasets: DatasetBinding[];
	callback?: string;
	request: ApiRequest;
}

export function parseDatasetBindings(spec: string): DatasetBinding[] {
	return spec.trim().split(/\s+/).flatMap(binding => {
		const parts = /^([^=:]+)=([^=:]+)(?::([UAN]))?$/i.exec(binding);
		if (!parts) { return []; }
		const [, serverId, localId, filter] = parts;
		return [{ serverId, localId, ...filter && { filter: filter.toUpperCase() as NexacroFilter } }];
	});
}

export function parseTransactionArgs(spec: string): NexacroParam[] {
	return [...spec.matchAll(/(?:^|\s)([^\s=]+)=('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|[^\s]*)/g)].map(([, id, token]) => {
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

export function resolveServiceUrl(rawUrl: string, serviceUrls?: Record<string, string>): string {
	const raw = rawUrl.trim();
	if (!raw || absoluteHttp(raw) || /^\{\{\s*baseUrl\s*\}\}/.test(raw)) { return raw; }
	const service = /^([^:/?#]+)::(.*)$/s.exec(raw);
	if (!service) { return joinUrl('{{baseUrl}}', raw); }
	const [, id, path] = service;
	const base = (serviceUrls && Object.hasOwn(serviceUrls, id) ? serviceUrls[id] : '').trim();
	if (!base) { return joinUrl('{{baseUrl}}', path); }
	return joinUrl(absoluteHttp(base) ? base : joinUrl('{{baseUrl}}', base), path);
}

const codecs = {
	ssv: { decode: decodeSsv, encode: encodeSsv },
	'platform-xml': { decode: decodePlatformXml, encode: encodePlatformXml },
	'nexacro-json': { decode: decodeNexacroJson, encode: encodeNexacroJson },
};

function isNexacroMode(mode: BodyMode): mode is NexacroFormat {
	return Object.hasOwn(codecs, mode);
}

function encode(payload: NexacroPayload, filters?: Record<string, NexacroFilter>): string {
	return codecs[payload.format].encode(payload, { filters, pretty: true });
}

function sampleDataset(dataset: NexacroDataset, id: string, filter?: NexacroFilter): NexacroDataset {
	if (dataset.rows.length || !dataset.columns.length) { return { ...dataset, id }; }
	return {
		...dataset, id,
		rows: [{ type: filter === 'U' ? 'I' : 'N', values: Object.fromEntries(dataset.columns.map(col => [col.id, ''])) }],
	};
}

export function transactionDrafts(
	xfdlXml: string, script: string,
	opts?: { wrappers?: readonly TransactionWrapperConfig[]; serviceUrls?: Record<string, string>; defaultFormat?: NexacroFormat },
): TransactionDraft[] {
	const { transactions, dataObjects } = analyzeFormCalls(script, opts?.wrappers);
	const datasets = new Map(extractFormDatasets(xfdlXml).map(ds => [ds.id, ds]));
	const format = opts?.defaultFormat ?? 'ssv';
	const used = new Set<string>();
	const uniqueId = (name: string) => {
		let id = name;
		for (let suffix = 2; used.has(id); suffix++) { id = name + ':' + suffix; }
		used.add(id);
		return id;
	};
	const drafts = transactions.map((tx): TransactionDraft => {
		const inDatasets = parseDatasetBindings(tx.inDatasets ?? '');
		const outDatasets = parseDatasetBindings(tx.outDatasets ?? '')
			.map(({ localId, serverId, filter }) => ({ localId: serverId, serverId: localId, ...filter && { filter } }));
		const payload: NexacroPayload = {
			format, parameters: parseTransactionArgs(tx.arguments ?? ''),
			datasets: inDatasets.flatMap(binding => {
				const ds = datasets.get(binding.localId);
				return ds ? [sampleDataset(ds, binding.serverId, binding.filter)] : [];
			}),
		};
		const filters = Object.fromEntries(inDatasets.map(binding => [binding.serverId, binding.filter ?? 'A']));
		const rawUrl = tx.url ?? '';
		const request = { ...emptyRequest(), method: 'POST', url: resolveServiceUrl(rawUrl, opts?.serviceUrls) };
		return {
			id: uniqueId(tx.svcId || tx.callee), kind: 'transaction', method: request.method, rawUrl, inDatasets, outDatasets,
			callback: tx.callback, request: { ...request, ...withBodyMode(request, format), body: encode(payload, filters) },
		};
	});
	const objects = formObjects(xfdlXml);
	const declarations = new Map(objects.filter(el => elementName(el) === 'DataObject' && el.attribs.id)
		.map(el => [el.attribs.id, el.attribs.url ?? '']));
	const otherObjects = new Set(objects.filter(el => elementName(el) !== 'DataObject').map(el => el.attribs.id));
	const draftObject = (id: string, rawUrl: string, method: string): TransactionDraft => ({
		id: uniqueId(id), kind: 'dataObject', method, rawUrl, inDatasets: [], outDatasets: [],
		request: { ...emptyRequest(), method, url: resolveServiceUrl(rawUrl, opts?.serviceUrls) },
	});
	for (const [id, url] of declarations) {
		if (url) { drafts.push(draftObject(id, url, 'GET')); }
	}
	for (const call of dataObjects) {
		if (otherObjects.has(call.objectId) || (!declarations.has(call.objectId) && !call.url)) { continue; }
		const url = call.url ?? (call.kind === 'load' ? declarations.get(call.objectId) : undefined) ?? '';
		const method = call.method?.trim().toUpperCase() || 'GET';
		drafts.push(draftObject(call.svcId || call.objectId, url, method));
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
	const sample = sampleDataset(ds, id);
	const { bodyMode, body } = req;
	if (isNexacroMode(bodyMode)) {
		const payload: NexacroPayload = body.trim()
			? codecs[bodyMode].decode(body) : { format: bodyMode, parameters: [], datasets: [] };
		const index = payload.datasets.findIndex(dataset => dataset.id === id);
		if (index < 0) { payload.datasets.push(sample); }
		else { payload.datasets[index] = sample; }
		return { body: encode(payload) };
	}
	if (bodyMode === 'form') {
		const existing = new Set(req.form.map(field => field.key));
		const fields = ds.columns.filter(col => !existing.has(col.id))
			.map(({ id }) => ({ key: id, value: sample.rows[0]?.values[id] ?? '', enabled: true }));
		return { form: [...req.form, ...fields] };
	}
	if (bodyMode === 'xml') { return { body: insertXml(body, id, sample.rows) }; }
	const mode = bodyMode === 'json' ? {} : withBodyMode(req, 'json');
	const rows = sample.rows.map(row => Object.fromEntries(ds.columns.map(col =>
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
	const { parameters, datasets } = codecs[req.bodyMode].decode(req.body);
	return { ...mode, body: encode({ format: targetMode, parameters, datasets }) };
}
