import assert from 'node:assert/strict';
import {
	detectNexacroFormat, extractFormDatasets, isNexacroBinary, nexacroErrorInfo, type NexacroPayload,
} from '../core/nexacroData';
import { decodeSsv, encodeSsv, prettySsv, SSV_ETX, SSV_RS, SSV_US } from '../core/ssv';
import { decodePlatformXml, encodePlatformXml } from '../core/platformXml';
import { decodeNexacroJson, encodeNexacroJson } from '../core/nexacroJson';

const decimal = '123456789012345678901234.1234567';
const payload: NexacroPayload = {
	format: 'ssv',
	parameters: [
		{ id: 'ErrorCode', type: 'INT', value: '-2' },
		{ id: 'undefined', type: 'STRING' },
		{ id: 'empty', type: 'STRING', value: '' },
		{ id: 'query', type: 'STRING', value: 'a=b=c <example>&"quotes"' },
	],
	datasets: [{
		id: 'ds',
		constColumns: [{ id: 'constant', type: 'BIGDECIMAL', size: 31, value: decimal }],
		columns: [
			{ id: 'amount', type: 'BIGDECIMAL', size: 31 },
			{ id: 'text', type: 'STRING', size: 256, prop: 'text', sumtext: 'sum: total' },
		],
		rows: [
			{ type: 'N', values: { amount: undefined, text: '' } },
			{ type: 'I', values: { amount: decimal, text: ' <>&\r\n가 ' } },
			{ type: 'U', values: { amount: '0', text: 'updated' }, orgValues: { amount: decimal, text: 'original' } },
			{ type: 'D', values: { amount: '-1', text: 'deleted' } },
		],
	}],
};

suite('Nexacro wire formats', () => {
	for (const [format, encode, decode] of [
		['SSV', encodeSsv, decodeSsv],
		['Platform XML', encodePlatformXml, decodePlatformXml],
		['Nexacro JSON', encodeNexacroJson, decodeNexacroJson],
	] as const) {
		test(format + ' preserves exact values, column metadata and original rows', () => {
			const decoded = decode('\ufeff' + encode(payload));
			assert.equal(decoded.datasets[0].constColumns[0].value, decimal);
			assert.deepEqual(decoded.datasets[0].rows, payload.datasets[0].rows);
			assert.deepEqual(decoded.datasets[0].columns, payload.datasets[0].columns.map(col => ({
				...col, prop: col.prop, sumtext: col.sumtext,
			})));
			assert.deepEqual(decoded.parameters, payload.parameters.map(param => ({ ...param, size: undefined, value: param.value })));
		});
		test(format + ' filters A, U and N independently per dataset', () => {
			const two = { ...payload, datasets: [...payload.datasets, { ...payload.datasets[0], id: 'second' }] };
			for (const [filter, types] of [
				['A', ['D', 'N', 'I', 'U']], ['U', ['D', 'I', 'U']], ['N', ['N', 'N', 'N']],
			] as const) {
				const [filtered, all] = decode(encode(two, { filters: { ds: filter } })).datasets;
				assert.deepEqual(filtered.rows.map(row => row.type), [...types]);
				assert.deepEqual(all.rows.map(row => row.type), ['N', 'I', 'U', 'D']);
				assert.equal(filtered.rows.find(row => row.type === 'U')?.orgValues?.amount, filter === 'N' ? undefined : decimal);
				if (filter === 'N') { assert.ok(filtered.rows.every(row => !row.orgValues)); }
			}
		});
	}
	test('SSV emits Const and RowType headers followed by O and an empty closing record', () => {
		const wire = encodeSsv(payload);
		assert.ok(wire.indexOf('_Const_') < wire.indexOf('_RowType_'));
		assert.ok(wire.includes(['N', SSV_ETX, ''].join(SSV_US)));
		assert.ok(wire.includes(SSV_RS + ['O', decimal, 'original'].join(SSV_US)));
		assert.ok(wire.endsWith(SSV_RS.repeat(2)));
		assert.ok(prettySsv(wire).includes('\nN | <null> | \n'));
	});
	test('SSV custom separators, duplicate variables, orphan O and missing dataset delimiter', () => {
		const wire = 'SSV:en_US~p:INT(9)=1~p=left=right~Dataset:ds~_RowType_|amount~O|ignored~U|x~O|prev~O|extra~Dataset:next~_RowType_|name~I|';
		const result = decodeSsv(wire, { rs: '~', us: '|' });
		assert.equal(result.codePage, 'en_US');
		assert.deepEqual(result.parameters, [{ id: 'p', type: 'STRING', size: undefined, value: 'left=right' }]);
		assert.equal(result.warnings?.length, 2);
		assert.equal(result.datasets[0].rows[0].orgValues?.amount, 'prev');
		assert.equal(result.datasets[1].rows[0].values.name, '');
		assert.equal(decodeSsv(encodeSsv(result, { rs: '~', us: '|' }), { rs: '~', us: '|' }).datasets.length, 2);
		assert.throws(() => decodeSsv('plain text'), /SSV/);
	});
	test('SSV splits variables within each record, using the last value and decoding ETX', () => {
		for (const opts of [{ rs: SSV_RS, us: SSV_US }, { rs: '~', us: '|' }]) {
			const wire = ['SSV:utf-8', 'ErrorCode=0', 'ErrorCode=-1|ErrorMsg=bad=x|unset=\x03', 'Dataset:d',
				'_Const_|key=\x03', '_RowType_|x', ''].join(opts.rs).replaceAll('|', opts.us);
			const decoded = decodeSsv(wire, opts);
			assert.deepEqual(decoded.parameters.map(p => p.value), ['-1', 'bad=x', undefined]);
			assert.equal(decoded.datasets[0].constColumns[0].value, undefined);
			assert.equal(nexacroErrorInfo(decoded).level, 'error');
			assert.ok(prettySsv(wire, opts).includes('\nErrorCode=-1 | ErrorMsg=bad=x'));
			assert.ok(encodeSsv(decoded, opts).includes('key:STRING=\x03'));
			assert.deepEqual(decodeSsv(encodeSsv(decoded, opts), opts), decoded);
		}
	});
	test('SSV rejects literal separator and ETX row values that cannot roundtrip', () => {
		for (const value of [SSV_RS, SSV_US, SSV_ETX]) {
			const dataset = { ...payload.datasets[0], rows: [{ type: 'N' as const, values: { text: value } }] };
			assert.throws(() => encodeSsv({ ...payload, datasets: [dataset] }), /SSV/);
		}
	});
	test('Platform XML accepts namespace prefixes and distinguishes Parameter forms and Col forms', () => {
		const text = '<n:Root xmlns:n="http://www.nexacroplatform.com/platform/dataset" version="4001">'
			+ '<n:Parameters><n:Parameter id="unspecified" type="STRING"/><n:Parameter id="empty"></n:Parameter>'
			+ '<n:Parameter id="quoted>"> &amp; <![CDATA[<&]]></n:Parameter></n:Parameters>'
			+ '<n:Dataset id="ds"><n:ColumnInfo><n:Column id="a"/><n:Column id="b"/></n:ColumnInfo>'
			+ '<n:Rows><n:Row><n:Col id="a"/></n:Row><n:Row><n:Col id="a"></n:Col></n:Row></n:Rows></n:Dataset></n:Root>';
		const result = decodePlatformXml(text);
		assert.equal(result.version, '4001');
		assert.deepEqual(result.parameters.map(p => p.value), [undefined, '', ' & <&']);
		assert.deepEqual(result.datasets[0].rows.map(row => row.values), [{ a: '', b: undefined }, { a: '', b: undefined }]);
		const xml = encodePlatformXml(payload);
		assert.ok(xml.indexOf('<ConstColumn') < xml.indexOf('<Column '));
		assert.ok(xml.includes('<OrgRow>'));
		assert.ok(xml.includes('<Parameter id="undefined" type="STRING"/>'));
		assert.ok(xml.includes('<Parameter id="empty" type="STRING"></Parameter>'));
		assert.throws(() => decodePlatformXml('<data/>'), /Root/);
	});
	test('Nexacro JSON reads numeric tokens before rounding and infers omitted types', () => {
		const result = decodeNexacroJson('{"Parameters":[{"id":"i","value":900719925474099311},{"id":"f","value":1.20e-8},{"id":"s","value":"12"}],'
			+ '"Datasets":[{"id":"ds","ColumnInfo":{"ConstColumn":[{"id":"k","value":42}],"Column":[{"id":"n"},{"id":"missing"}]},'
			+ '"Rows":[{"_RowType_":"O","n":"orphan"},{"n":' + decimal + '},{"_RowType_":"U","n":null},'
			+ '{"_RowType_":"O","n":-0},{"_RowType_":"O","n":"orphan"},{"_RowType_":"D","n":""}]}]}');
		assert.equal(result.version, '1.0');
		assert.deepEqual(result.parameters.map(p => [p.type, p.value]), [['INT', '900719925474099311'], ['FLOAT', '1.20e-8'], ['STRING', '12']]);
		assert.equal(result.datasets[0].constColumns[0].type, 'INT');
		assert.equal(result.datasets[0].columns[0].type, 'STRING');
		assert.deepEqual(result.datasets[0].rows, [
			{ type: 'N', values: { n: decimal, missing: undefined } },
			{ type: 'U', values: { n: undefined, missing: undefined }, orgValues: { n: '-0', missing: undefined } },
			{ type: 'D', values: { n: '', missing: undefined } },
		]);
		assert.throws(() => decodeNexacroJson('[]'), /JSON/);
	});
	test('JSON keeps null, missing, empty and exact scalar tokens even when another cell changes', () => {
		const data = decodeNexacroJson('{"Parameters":[{"id":"p","value":null}],"Datasets":[{"id":"d",'
			+ '"ColumnInfo":{"ConstColumn":[{"id":"c","value":null}],"Column":[{"id":"missing"}]},'
			+ '"Rows":[{"x":null,"y":"","n":9007199254740993123,"b":false},{"_RowType_":"U"},{"_RowType_":"O","x":null}]}]}');
		data.datasets[0].rows[0].values.a = 'edited';
		const encoded = encodeNexacroJson(data);
		assert.ok(encoded.includes('"n":9007199254740993123'));
		const { Parameters, Datasets: [ds] } = JSON.parse(encoded);
		assert.equal(Parameters[0].value, null);
		assert.equal(ds.ColumnInfo.ConstColumn[0].value, null);
		assert.deepEqual([ds.Rows[0].x, ds.Rows[0].y, 'missing' in ds.Rows[0], ds.Rows[0].b, ds.Rows[2].x], [null, '', false, false, null]);
	});
	test('malformed explicit ErrorCode never indicates success', () => {
		for (const value of ['-1oops', '3.7', '', 'Infinity', undefined]) {
			const result = nexacroErrorInfo({ ...payload, parameters: [{ id: 'ErrorCode', value }, { id: 'ErrorMsg', value: 'bad' }] });
			assert.equal(result.level, 'error');
			assert.ok(result.message.includes(String(value)) && result.message.includes('bad'));
		}
	});
	test('ErrorCode level, explicit flag and exact-case parameter priority', () => {
		for (const [value, code, level, message] of [
			['-10', -10, 'error', 'FAILED'], ['0', 0, 'ok', 'SUCCESS'], ['3', 3, 'ok', 'SUCCESS'],
		] as const) {
			assert.deepEqual(nexacroErrorInfo({ ...payload, parameters: [{ id: 'errorcode', value }] }), { code, level, message, explicit: true });
		}
		assert.deepEqual(nexacroErrorInfo({ ...payload, parameters: [] }), { code: 0, level: 'ok', message: 'SUCCESS', explicit: false });
		assert.deepEqual(nexacroErrorInfo({ ...payload, parameters: [
			{ id: 'errorcode', value: '5' }, { id: 'ErrorCode', value: '-7' }, { id: 'errormsg', value: 'fallback' }, { id: 'ErrorMsg', value: '' },
		] }), { code: -7, level: 'error', message: '', explicit: true, serverMessage: '' });
	});
	test('detects wire formats without a Content-Type and binary with or without a Content-Type', () => {
		assert.equal(detectNexacroFormat('\ufeffSSV' + SSV_RS), 'ssv');
		assert.equal(detectNexacroFormat('<Root><Dataset id="ds"/></Root>', 'text/plain'), 'platform-xml');
		assert.equal(detectNexacroFormat('<Root xmlns:nexacro="http://www.nexacroplatform.com/platform/dataset"/>'), 'platform-xml');
		assert.equal(detectNexacroFormat('{"Datasets":[]}'), undefined);
		assert.equal(detectNexacroFormat('{"Datasets":[1,2]}'), undefined);
		assert.equal(detectNexacroFormat('{"Datasets":[{"id":"d","Rows":[]}]}'), 'nexacro-json');
		assert.equal(detectNexacroFormat('{"Parameters":[{"id":"p"}]}'), 'nexacro-json');
		assert.equal(detectNexacroFormat('{"version":"1.0","Parameters":[]}'), 'nexacro-json');
		assert.equal(detectNexacroFormat('{"Parameters":[]}'), undefined);
		assert.equal(detectNexacroFormat('{"Datasets":[],'), undefined);
		assert.equal(detectNexacroFormat('<data><Row/></data>'), undefined);
		assert.equal(isNexacroBinary('Application/Octet-stream; charset=binary'), true);
		for (const b of [0x01, 0x5e, 0x9c, 0xda]) {
			assert.equal(isNexacroBinary('text/plain', Uint8Array.of(0x78, b)), true);
		}
		assert.equal(isNexacroBinary(undefined, new TextEncoder().encode('BIN:')), true);
		assert.equal(isNexacroBinary('text/plain', new TextEncoder().encode('SSV:utf-8')), false);
	});
	test('extracts form-owned datasets with column metadata and exact XML text', () => {
		const text = '<FDL><Form><Dataset id="outside"/><Objects><Dataset id="ds">'
			+ '<ColumnInfo><ConstColumn id="c" type="INT" size="8" value="42"/>'
			+ '<Column id="d" type="BIGDECIMAL" size="31"/><Column id="label" prop="text" sumtext="a&amp;b"/></ColumnInfo>'
			+ '<Rows><Row><Col id="d">' + decimal + '</Col><Col id="label"> &lt;&amp;가 </Col></Row></Rows>'
			+ '</Dataset></Objects></Form></FDL>';
		const [ds, extra] = extractFormDatasets(text);
		assert.equal(extra, undefined);
		assert.equal(ds.id, 'ds');
		assert.deepEqual(ds.constColumns[0], { id: 'c', type: 'INT', size: 8, value: '42' });
		assert.deepEqual(ds.columns[1], { id: 'label', type: 'STRING', size: undefined, prop: 'text', sumtext: 'a&b' });
		assert.deepEqual(ds.rows[0], { type: 'N', values: { d: decimal, label: ' <&가 ' } });
	});
});
