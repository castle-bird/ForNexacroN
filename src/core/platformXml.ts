import {
	elementName, elementText, filteredRows, PLATFORM_XML_NS, readXmlDataset, wireSize, xmlChildren, xmlElements,
	type NexacroDataset, type NexacroFilter, type NexacroPayload, type NexacroRow,
} from './nexacroData';

export function decodePlatformXml(text: string): NexacroPayload {
	const root = xmlElements(text).find(el => elementName(el) === 'Root');
	if (!root) { throw new Error('Platform XML Root 요소가 없습니다.'); }
	const parameters = xmlChildren(xmlChildren(root, 'Parameters')[0], 'Parameter').filter(el => el.attribs.id).map(el => {
		const { id, type, size } = el.attribs;
		const selfClosing = text.slice(el.startIndex ?? 0, (el.endIndex ?? -1) + 1).endsWith('/>');
		return { id, type, size: wireSize(size), value: selfClosing ? undefined : elementText(el) };
	});
	return {
		format: 'platform-xml', version: root.attribs.ver ?? root.attribs.version,
		parameters, datasets: xmlChildren(root, 'Dataset').filter(el => el.attribs.id).map(readXmlDataset),
	};
}

export function escapeWireXml(text: string): string {
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;').replaceAll('\r', '&#13;');
}

function attrs(fields: Record<string, string | number | undefined>): string {
	return Object.entries(fields).filter(([, value]) => value !== undefined)
		.map(([name, value]) => ' ' + name + '="' + escapeWireXml(String(value)).replaceAll('\n', '&#10;').replaceAll('\t', '&#9;') + '"')
		.join('');
}

function values(dataset: NexacroDataset, data: NexacroRow['values'], indent: string): string[] {
	const ids = new Set([...dataset.columns.map(col => col.id), ...Object.keys(data)]);
	return [...ids].flatMap(id => {
		const value = Object.hasOwn(data, id) ? data[id] : undefined;
		return value === undefined ? [] : [indent + '<Col' + attrs({ id }) + '>' + escapeWireXml(value) + '</Col>'];
	});
}

const rowType = { I: 'insert', U: 'update', D: 'delete', N: undefined };

export function encodePlatformXml(payload: NexacroPayload, opts?: { filters?: Record<string, NexacroFilter> }): string {
	const lines = ['<?xml version="1.0" encoding="UTF-8"?>',
		'<Root' + attrs({ xmlns: PLATFORM_XML_NS, ver: payload.version || '4000' }) + '>'];
	if (payload.parameters.length) {
		lines.push('  <Parameters>');
		for (const { id, type, size, value } of payload.parameters) {
			const tag = '    <Parameter' + attrs({ id, type, size });
			lines.push(value === undefined ? tag + '/>' : tag + '>' + escapeWireXml(value) + '</Parameter>');
		}
		lines.push('  </Parameters>');
	}
	for (const dataset of payload.datasets) {
		lines.push('  <Dataset' + attrs({ id: dataset.id }) + '>', '    <ColumnInfo>');
		for (const col of dataset.constColumns) {
			lines.push('      <ConstColumn' + attrs({ ...col }) + '/>');
		}
		for (const col of dataset.columns) {
			lines.push('      <Column' + attrs({ ...col }) + '/>');
		}
		lines.push('    </ColumnInfo>', '    <Rows>');
		for (const row of filteredRows(dataset, opts?.filters)) {
			lines.push('      <Row' + attrs({ type: rowType[row.type] }) + '>', ...values(dataset, row.values, '        '));
			if (row.type === 'U' && row.orgValues) {
				lines.push('        <OrgRow>', ...values(dataset, row.orgValues, '          '), '        </OrgRow>');
			}
			lines.push('      </Row>');
		}
		lines.push('    </Rows>', '  </Dataset>');
	}
	lines.push('</Root>');
	return lines.join('\n');
}
