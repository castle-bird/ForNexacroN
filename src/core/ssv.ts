import {
	filteredRows, wireSize, type NexacroColumn, type NexacroDataset, type NexacroFilter,
	type NexacroParam, type NexacroPayload, type NexacroRow,
} from './nexacroData';

export const SSV_RS = '\x1e';
export const SSV_US = '\x1f';
export const SSV_ETX = '\x03';

interface Separators { rs?: string; us?: string }

function separators({ rs = SSV_RS, us = SSV_US }: Separators = {}) {
	if (rs.includes(us) || us.includes(rs) || rs.includes(SSV_ETX) || us.includes(SSV_ETX)) {
		throw new Error('SSV 레코드와 필드에 서로 다른 구분 문자를 지정해 주세요.');
	}
	return { rs, us };
}

function declaration(text: string): NexacroParam & { type: string } {
	const index = text.indexOf('=');
	const [id, rawType] = (index < 0 ? text : text.slice(0, index)).split(':');
	const [, type, length] = /^([^()]+)(?:\((\d+)\))?$/.exec(rawType ?? '') ?? [];
	const value = index < 0 ? undefined : text.slice(index + 1);
	return { id, type: type ?? 'STRING', size: wireSize(length), value: decodeValue(value) };
}

function column(text: string): NexacroColumn {
	const [id, type = '', prop, ...sumtext] = text.split(':');
	const parsed = declaration(id + ':' + type);
	return { id, type: parsed.type, size: parsed.size, prop: prop || undefined, sumtext: sumtext.length ? sumtext.join(':') : undefined };
}

const decodeValue = (text: string | undefined) => text === SSV_ETX ? undefined : text;

function readDataset(id: string, records: string[], us: string, warnings: string[]): NexacroDataset {
	const dataset: NexacroDataset = { id, constColumns: [], columns: [], rows: [] };
	let record = 0;
	if (records[record]?.split(us, 1)[0] === '_Const_') {
		dataset.constColumns = records[record++].split(us).slice(1).filter(Boolean)
			.map(declaration);
	}
	if (records[record]?.split(us, 1)[0] !== '_RowType_') {
		warnings.push(id + ': _RowType_ 헤더가 없습니다.');
		return dataset;
	}
	dataset.columns = records[record++].split(us).slice(1).filter(Boolean).map(column);
	let updated: NexacroRow | undefined;
	for (; record < records.length; record++) {
		const [type, ...fields] = records[record].split(us);
		const values = Object.fromEntries(dataset.columns.map((col, i) => [col.id, decodeValue(fields[i])]));
		if (type === 'O') {
			if (updated) { updated.orgValues = values; }
			else { warnings.push(id + ': 대응하는 U 행이 없는 O 행을 건너뛰었습니다.'); }
		} else if (type === 'N' || type === 'I' || type === 'U' || type === 'D') {
			dataset.rows.push({ type, values });
		} else {
			warnings.push(id + ': 알 수 없는 행 유형 ' + type);
		}
		updated = type === 'U' ? dataset.rows.at(-1) : undefined;
	}
	return dataset;
}

export function decodeSsv(text: string, opts?: Separators): NexacroPayload {
	const { rs, us } = separators(opts);
	const records = text.replace(/^\ufeff/, '').split(rs);
	const header = /^SSV(?::(.+))?$/.exec(records[0]);
	if (!header) { throw new Error('SSV 헤더가 올바르지 않습니다.'); }
	const params = new Map<string, NexacroParam>();
	const datasets: NexacroDataset[] = [], warnings: string[] = [];
	let i = 1;
	for (; i < records.length && !records[i].startsWith('Dataset:'); i++) {
		for (const field of records[i].split(us)) {
			const param = declaration(field);
			if (param.id) { params.set(param.id, param); }
		}
	}
	for (; i < records.length; i++) {
		if (!records[i].startsWith('Dataset:')) { continue; }
		const id = records[i].slice('Dataset:'.length);
		const first = ++i;
		while (records[i] && !records[i].startsWith('Dataset:')) { i++; }
		datasets.push(readDataset(id, records.slice(first, i), us, warnings));
		if (records[i]?.startsWith('Dataset:')) { i--; }
	}
	return { format: 'ssv', codePage: header[1], parameters: [...params.values()], datasets, ...warnings.length && { warnings } };
}

function encodeDeclaration(field: NexacroParam): string {
	const type = field.type ?? (field.size !== undefined ? 'STRING' : undefined);
	return field.id + (type ? ':' + type + (field.size === undefined ? '' : '(' + field.size + ')') : '');
}

function encodeVariable(field: NexacroParam) {
	if (field.value === SSV_ETX) { throw new Error('SSV의 ETX 문자는 null 값에 예약되어 있습니다.'); }
	return encodeDeclaration(field) + '=' + (field.value ?? SSV_ETX);
}

export function encodeSsv(payload: NexacroPayload, opts?: Separators & { filters?: Record<string, NexacroFilter> }): string {
	const { rs, us } = separators(opts);
	const check = (text: string, separator?: string): string => {
		if (text.includes(rs) || (separator !== undefined && text.includes(separator))) {
			throw new Error('SSV 값에 구분 문자가 포함되어 있습니다.');
		}
		return text;
	};
	const records = ['SSV:' + check(payload.codePage || 'utf-8'), ...payload.parameters.map(param => check(encodeVariable(param), us))];
	for (const dataset of payload.datasets) {
		records.push('Dataset:' + check(dataset.id));
		if (dataset.constColumns.length) {
			records.push(['_Const_', ...dataset.constColumns.map(col => check(encodeVariable(col), us))].join(us));
		}
		const columns = dataset.columns.map(col => encodeDeclaration(col)
			+ (col.prop !== undefined || col.sumtext !== undefined ? ':' + (col.prop ?? '') : '')
			+ (col.sumtext === undefined ? '' : ':' + col.sumtext));
		records.push(['_RowType_', ...columns.map(col => check(col, us))].join(us));
		const line = (type: string, values: NexacroRow['values']) => [type, ...dataset.columns.map(col => {
			const value = Object.hasOwn(values, col.id) ? values[col.id] : undefined;
			if (value === undefined) { return SSV_ETX; }
			if (value === SSV_ETX) { throw new Error('SSV의 ETX 문자는 null 값에 예약되어 있습니다.'); }
			return check(value, us);
		})].join(us);
		for (const row of filteredRows(dataset, opts?.filters)) {
			records.push(line(row.type, row.values));
			if (row.type === 'U' && row.orgValues) { records.push(line('O', row.orgValues)); }
		}
		records.push('');
	}
	return records.join(rs) + rs;
}

export function prettySsv(text: string, opts?: Separators): string {
	const { rs, us } = separators(opts);
	return text.split(rs).map(row => row.replaceAll(us, ' | ').replaceAll(SSV_ETX, '<null>')).join('\n');
}
