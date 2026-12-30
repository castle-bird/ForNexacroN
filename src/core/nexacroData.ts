import { isTag, type Element } from 'domhandler';
import { parseDocument } from 'htmlparser2';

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
	const filter = filters && Object.hasOwn(filters, dataset.id) ? filters[dataset.id] : 'A';
	return dataset.rows.filter(row => filter === 'U' ? row.type !== 'N' : filter !== 'N' || row.type !== 'D');
}

export function nexacroErrorInfo(payload: NexacroPayload): { code: number; message: string; level: 'ok' | 'warn' | 'error'; explicit: boolean } {
	const param = (id: string) => payload.parameters.find(p => p.id === id)
		?? payload.parameters.find(p => p.id.toLowerCase() === id.toLowerCase());
	const errorCode = param('ErrorCode');
	const number = Number(errorCode?.value);
	const code = Number.isFinite(number) ? number : 0;
	const message = param('ErrorMsg')?.value ?? (code === 0 ? 'SUCCESS' : 'FAILED');
	return { code, message, level: code < 0 ? 'error' : code > 0 ? 'warn' : 'ok', explicit: errorCode !== undefined };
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
			if (Array.isArray(data.Datasets) || (Array.isArray(data.Parameters) && Object.hasOwn(data, 'version'))) {
				return 'nexacro-json';
			}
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

export function formObjects(xml: string): Element[] {
	const roots = xmlElements(xml);
	const fdl = roots.find(el => elementName(el) === 'FDL');
	const forms = fdl ? xmlChildren(fdl, 'Form') : roots.filter(el => elementName(el) === 'Form');
	return forms.flatMap(form => xmlChildren(form, 'Objects')).flatMap(el => el.children.filter(isTag));
}

export function extractFormDatasets(xfdlXml: string): NexacroDataset[] {
	return formObjects(xfdlXml).filter(el => elementName(el) === 'Dataset' && el.attribs.id).map(readXmlDataset);
}
