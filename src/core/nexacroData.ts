import { isTag, type Element } from 'domhandler';
import { parseDocument } from 'htmlparser2';

import { readScopes } from './checkRules';
import type { FormCallAnalysis } from './calls';
import { decodeSsv, encodeSsv } from './ssv';
import { decodePlatformXml, encodePlatformXml } from './platformXml';
import { decodeNexacroJson, encodeNexacroJson } from './nexacroJson';

export type NexacroFormat = 'ssv' | 'platform-xml' | 'nexacro-json';
export interface NexacroParam { id: string; type?: string; size?: number; value?: string }
export interface NexacroConstColumn { id: string; type: string; size?: number; value?: string }
export interface NexacroColumn { id: string; type: string; size?: number; prop?: string; sumtext?: string }
type NexacroRowType = 'N' | 'I' | 'U' | 'D';
export interface NexacroRow {
	type: NexacroRowType;
	values: Record<string, string | undefined>;
	orgValues?: Record<string, string | undefined>;
}
export interface NexacroDataset {
	id: string;
	constColumns: NexacroConstColumn[];
	columns: NexacroColumn[];
	rows: NexacroRow[];
}
export interface NexacroPayload {
	format: NexacroFormat;
	codePage?: string;
	version?: string;
	parameters: NexacroParam[];
	datasets: NexacroDataset[];
	warnings?: string[];
}
export type NexacroFilter = 'U' | 'A' | 'N';

export function filteredRows(dataset: NexacroDataset, filters?: Record<string, NexacroFilter>): NexacroRow[] {
	// A missing filter map means raw codec roundtrip. Drafts explicitly supply N for omitted suffixes.
	if (!filters || !Object.hasOwn(filters, dataset.id)) { return dataset.rows; }
	const filter = filters[dataset.id];
	const current = dataset.rows.filter(row => row.type !== 'D');
	if (filter === 'N') { return current.map(({ values }) => ({ type: 'N', values })); }
	return [...dataset.rows.filter(row => row.type === 'D'), ...current.filter(row => filter === 'A' || row.type !== 'N')];
}

export function decodeNexacroPayload(format: NexacroFormat, text: string, opts?: { rs?: string; us?: string }): NexacroPayload {
	if (format === 'ssv') { return decodeSsv(text, opts); }
	return format === 'platform-xml' ? decodePlatformXml(text) : decodeNexacroJson(text);
}

export function encodeNexacroPayload(payload: NexacroPayload, opts?: {
	rs?: string; us?: string; filters?: Record<string, NexacroFilter>; pretty?: boolean;
}): string {
	if (payload.format === 'ssv') { return encodeSsv(payload, opts); }
	return payload.format === 'platform-xml' ? encodePlatformXml(payload, opts) : encodeNexacroJson(payload, { pretty: true, ...opts });
}

export function nexacroErrorInfo(payload: NexacroPayload): {
	code: number; message: string; level: 'ok' | 'warn' | 'error'; explicit: boolean; serverMessage?: string;
} {
	const param = (id: string) => payload.parameters.find(p => p.id === id)
		?? payload.parameters.find(p => p.id.toLowerCase() === id.toLowerCase());
	const errorCode = param('ErrorCode');
	const raw = errorCode?.value;
	const code = !errorCode ? 0 : /^[+-]?\d+$/.test(raw?.trim() ?? '') ? Number(raw) : NaN;
	const serverMessage = param('ErrorMsg')?.value;
	const valid = Number.isInteger(code);
	const message = valid ? serverMessage ?? (code < 0 ? 'FAILED' : 'SUCCESS')
		: 'ErrorCode 판정 불가 (' + JSON.stringify(raw) + ')' + (serverMessage ? ' ' + serverMessage : '');
	return { code, message, level: valid && code >= 0 ? 'ok' : 'error', explicit: !!errorCode,
		...serverMessage !== undefined && { serverMessage } };
}

export const PLATFORM_XML_NS = 'http://www.nexacroplatform.com/platform/dataset';

export function detectNexacroFormat(text: string, _contentType?: string): NexacroFormat | undefined {
	const source = text.trimStart();
	if (/^SSV[:\x1e]/.test(source)) { return 'ssv'; }
	if (source.startsWith('<') && (source.includes('nexacroplatform.com/platform/dataset')
		|| (/<(?:[\w.-]+:)?Root\b/.test(source) && /<(?:[\w.-]+:)?(?:Parameters|Dataset)\b/.test(source)))) {
		return 'platform-xml';
	}
	if (source.startsWith('{')) {
		try {
			const data = JSON.parse(source) as { Datasets?: unknown; Parameters?: unknown; version?: unknown };
			const { Datasets, Parameters, version } = data;
			const hasId = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object'
				&& typeof (item as { id?: unknown }).id === 'string';
			if (Datasets !== undefined && (!Array.isArray(Datasets) || !Datasets.every(item => hasId(item)
				&& (Array.isArray(item.Rows) || (item.ColumnInfo && typeof item.ColumnInfo === 'object' && !Array.isArray(item.ColumnInfo)))))) {
				return undefined;
			}
			if (Parameters !== undefined && (!Array.isArray(Parameters) || !Parameters.every(hasId))) { return undefined; }
			if ((Datasets || Parameters) && (typeof version === 'string' || Datasets?.length || Parameters?.length)) { return 'nexacro-json'; }
		} catch { /* 일반 본문 */ }
	}
	return undefined;
}

export function isNexacroBinary(contentType?: string, firstBytes?: Uint8Array): boolean {
	if (/^\s*application\/octet-stream(?:\s*;|\s*$)/i.test(contentType ?? '')) { return true; }
	if (!firstBytes || firstBytes.length < 2) { return false; }
	const [a, b, c, d] = firstBytes;
	return (a === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(b))
		|| (a === 0x42 && b === 0x49 && c === 0x4e && d === 0x3a)
		|| (a === 0x1f && b === 0x8b);
}

export const xmlElements = (xml: string) => parseDocument(xml, {
	xmlMode: true, withStartIndices: true, withEndIndices: true,
}).children.filter(isTag);

export const elementName = (element: Element) => element.name.slice(element.name.lastIndexOf(':') + 1);
export const xmlChildren = (node: Element | undefined, name: string) =>
	node?.children.filter(isTag).filter(el => elementName(el) === name) ?? [];

export function elementText(element: Element): string {
	return element.children.map(child => child.type === 'text' ? child.data
		: child.type === 'cdata' ? child.children.map(node => node.type === 'text' ? node.data : '').join('') : '').join('');
}

export function wireSize(value: string | number | undefined): number | undefined {
	if (value === undefined || value === '') { return undefined; }
	const size = Number(value);
	return Number.isSafeInteger(size) && size >= 0 ? size : undefined;
}

function readXmlValues(row: Element, columns: NexacroColumn[]): NexacroRow['values'] {
	return Object.fromEntries([
		...columns.map(col => [col.id, undefined] as const),
		...xmlChildren(row, 'Col').filter(col => col.attribs.id).map(col => [col.attribs.id, elementText(col)] as const),
	]);
}

export function readXmlDataset(dataset: Element): NexacroDataset {
	const info = xmlChildren(dataset, 'ColumnInfo')[0];
	const fields = ({ attribs }: Element) => ({ id: attribs.id, type: attribs.type ?? 'STRING', size: wireSize(attribs.size) });
	const constColumns = xmlChildren(info, 'ConstColumn').filter(col => col.attribs.id)
		.map(col => ({ ...fields(col), value: col.attribs.value }));
	const columns = xmlChildren(info, 'Column').filter(col => col.attribs.id)
		.map(col => ({ ...fields(col), prop: col.attribs.prop, sumtext: col.attribs.sumtext }));
	const rows = xmlChildren(xmlChildren(dataset, 'Rows')[0], 'Row').map((row): NexacroRow => {
		const tag = row.attribs.type;
		const type = tag === 'insert' ? 'I' : tag === 'update' ? 'U' : tag === 'delete' ? 'D' : 'N';
		const original = type === 'U' ? xmlChildren(row, 'OrgRow')[0] : undefined;
		return { type, values: readXmlValues(row, columns), ...original && { orgValues: readXmlValues(original, columns) } };
	});
	return { id: dataset.attribs.id, constColumns, columns, rows };
}

export function formScopes(xml: string) {
	const roots = xmlElements(xml);
	const fdl = roots.find(el => elementName(el) === 'FDL');
	const forms = fdl ? xmlChildren(fdl, 'Form') : roots.filter(el => elementName(el) === 'Form');
	return forms.flatMap(readScopes);
}

export function extractFormDatasets(source: string | ReturnType<typeof formScopes>): NexacroDataset[] {
	const scopes = typeof source === 'string' ? formScopes(source) : source;
	return scopes.flatMap(scope => scope.objects).filter(({ element }) => elementName(element) === 'Dataset')
		.map(({ element, id, path }) => ({ ...readXmlDataset(element), id: path ?? id }));
}

/** A declared URL and load() are one source. A request() has its own URL and options. */
export function dataObjectSources(scopes: ReturnType<typeof formScopes>, calls: FormCallAnalysis['dataObjects']) {
	type Call = typeof calls[number];
	const sources: { objectId: string; url: string; call?: Call; inline?: boolean }[] = [];
	const others = new Set<string>();
	const loads = new Map(calls.filter(c => c.kind === 'load').map(c => [c.objectId, c]));
	for (const scope of scopes) {
		for (const { id, path, element } of [...scope.objects, ...scope.components]) {
			const objectId = path ?? id;
			if (elementName(element) !== 'DataObject') { others.add(objectId); continue; }
			const url = element.attribs.url?.trim() ?? '';
			const call = loads.get(objectId);
			const inline = !!xmlChildren(element, 'Contents').some(el => elementText(el).trim()) || !!element.attribs.data;
			if (url || call || inline) { sources.push({ objectId, url, call, inline }); }
		}
	}
	for (const call of calls) {
		if (call.kind === 'request' && !others.has(call.objectId)) {
			sources.push({ objectId: call.objectId, url: call.url ?? '', call });
		}
	}
	return sources;
}
