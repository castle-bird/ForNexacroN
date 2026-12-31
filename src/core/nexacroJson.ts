import {
	filteredRows, wireSize, type NexacroColumn, type NexacroConstColumn, type NexacroDataset,
	type NexacroFilter, type NexacroParam, type NexacroPayload, type NexacroRow,
} from './nexacroData';

type JsonObject = Record<string, unknown>;
class JsonNumber {
	constructor(readonly source: string) {}
}

const isObject = (value: unknown): value is JsonObject =>
	!!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof JsonNumber);
const objects = (value: unknown): JsonObject[] => Array.isArray(value) ? value.filter(isObject) : [];
const string = (value: unknown) => typeof value === 'string' ? value : undefined;

function textValue(value: unknown): string | undefined {
	if (value instanceof JsonNumber) { return value.source; }
	if (typeof value === 'string' || typeof value === 'boolean') { return String(value); }
	return undefined;
}

// The editor uses strings. Keep non-string JSON tokens invisible to structural equality and column IDs.
const tokens = Symbol('jsonTokens');
type WithTokens = { [tokens]?: JsonObject };
function withTokens<T extends object>(target: T, source: JsonObject): T {
	const entries = Object.entries(source).filter(([, v]) => v === null || typeof v === 'boolean' || v instanceof JsonNumber);
	if (entries.length) {
		Object.defineProperty(target, tokens, { value: Object.fromEntries(entries), enumerable: false, configurable: true });
	}
	return target;
}

function wireValues(fields: JsonObject & WithTokens) {
	const result = { ...fields };
	for (const [key, token] of Object.entries(fields[tokens] ?? {})) {
		if (!Object.hasOwn(fields, key) || fields[key] !== textValue(token)) { continue; }
		result[key] = token instanceof JsonNumber
			? (JSON as JSON & { rawJSON?: (source: string) => unknown }).rawJSON?.(token.source) ?? token.source : token;
	}
	return result;
}

function fields({ id, type, size }: JsonObject) {
	return { id: string(id) ?? '', type: string(type), size: wireSize(textValue(size)) };
}

function typedValue(field: JsonObject): NexacroParam & { type: string } {
	const info = fields(field);
	const value = field.value;
	const type = info.type ?? (value instanceof JsonNumber ? (/[.eE]/.test(value.source) ? 'FLOAT' : 'INT') : 'STRING');
	return withTokens({ ...info, type, value: textValue(value) }, { value });
}

function readRows(data: unknown, columns: NexacroColumn[]): NexacroRow[] {
	const rows: NexacroRow[] = [];
	let updated: NexacroRow | undefined;
	for (const record of Array.isArray(data) ? data : []) {
		if (!isObject(record)) { updated = undefined; continue; }
		const { _RowType_: type = 'N', ...cells } = record;
		const values = withTokens(Object.fromEntries([
			...columns.map(col => [col.id, undefined] as const),
			...Object.entries(cells).map(([id, value]) => [id, textValue(value)] as const),
		]), cells);
		if (type === 'O' && updated) { updated.orgValues = values; }
		if (type === 'N' || type === 'I' || type === 'U' || type === 'D') { rows.push({ type, values }); }
		updated = type === 'U' ? rows.at(-1) : undefined;
	}
	return rows;
}

function readDataset(dataset: JsonObject): NexacroDataset | undefined {
	const id = string(dataset.id);
	if (!id) { return undefined; }
	const info = isObject(dataset.ColumnInfo) ? dataset.ColumnInfo : {};
	const constColumns: NexacroConstColumn[] = objects(info.ConstColumn).map(typedValue).filter(col => col.id);
	const columns: NexacroColumn[] = objects(info.Column).map(col => {
		const { id, type, size } = fields(col);
		return { id, type: type ?? 'STRING', size, prop: string(col.prop), sumtext: string(col.sumtext) };
	}).filter(col => col.id);
	return { id, constColumns, columns, rows: readRows(dataset.Rows, columns) };
}

export function decodeNexacroJson(text: string): NexacroPayload {
	// The reviver receives the original number token, before any rounded Number is used.
	const data: unknown = JSON.parse(text.replace(/^\ufeff/, ''), (_key, value: unknown, context?: { source: string }) =>
		typeof value === 'number' ? new JsonNumber(context?.source ?? String(value)) : value);
	if (!isObject(data)) { throw new Error('Nexacro JSON은 객체여야 합니다.'); }
	return {
		format: 'nexacro-json', version: textValue(data.version) ?? '1.0',
		parameters: objects(data.Parameters).map(typedValue).filter(param => param.id),
		datasets: objects(data.Datasets).map(readDataset).filter(ds => ds !== undefined),
	};
}

export function encodeNexacroJson(payload: NexacroPayload, opts?: { filters?: Record<string, NexacroFilter>; pretty?: boolean }): string {
	const wireRow = (type: string, values: NexacroRow['values']) => ({ ...wireValues(values), _RowType_: type });
	return JSON.stringify({
		version: payload.version || '1.0',
		Parameters: payload.parameters.map(param => wireValues(
			Object.assign(Object.defineProperties({} as JsonObject & WithTokens, Object.getOwnPropertyDescriptors(param)), { type: param.type ?? 'STRING' }),
		)),
		Datasets: payload.datasets.map(dataset => ({
			id: dataset.id,
			ColumnInfo: {
				...dataset.constColumns.length && { ConstColumn: dataset.constColumns.map(col => wireValues(col as unknown as JsonObject & WithTokens)) },
				Column: dataset.columns,
			},
			Rows: filteredRows(dataset, opts?.filters).flatMap(row => [
				wireRow(row.type, row.values),
				...row.type === 'U' && row.orgValues ? [wireRow('O', row.orgValues)] : [],
			]),
		})),
	}, null, opts?.pretty ? 2 : undefined);
}
