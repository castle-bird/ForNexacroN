import { isTag } from 'domhandler';
import { decodeAttribute, elementAt, encodeAttribute, insertChildren } from './designEdit';
import { parseGridModel, resolveFormat, type GridBand, type GridFormat } from './gridModel';

export function requireGrid(xml: string, gridPath: number[]) {
	const model = parseGridModel(xml, gridPath);
	if (!model) {
		throw new Error('편집할 Grid를 찾을 수 없습니다.');
	}
	return model;
}

export function requireFormat(xml: string, gridPath: number[], formatId?: string): GridFormat {
	const format = resolveFormat(requireGrid(xml, gridPath), formatId);
	if (!format) {
		throw new Error('편집할 Grid 형식을 찾을 수 없습니다.');
	}
	return format;
}

export function childPath(xml: string, parent: number[], tag: string, id?: string): number[] | undefined {
	const index = elementAt(xml, parent)?.children.filter(isTag)
		.findIndex(node => node.name === tag && (id === undefined || decodeAttribute(node.attribs.id ?? '') === id)) ?? -1;
	return index < 0 ? undefined : [...parent, index];
}

export function sectionXml(tag: string, lines: string[], attrs = ''): string[] {
	return [`<${tag}${attrs}>`, ...lines.map(line => '  ' + line), `</${tag}>`];
}

export function gridRowXml(band: GridBand, size = 24): string {
	const attr = band === 'body' ? '' : ` band="${band === 'summary' ? 'summ' : band}"`;
	return `<Row size="${size}"${attr}/>`;
}

export function gridCellXml(col: number, row: number, text?: string): string {
	const attrs = (col ? ` col="${col}"` : '') + (row ? ` row="${row}"` : '') +
		(text === undefined ? '' : ` text="${encodeAttribute(text)}"`);
	return `<Cell${attrs}/>`;
}

export function gridBandXml(band: GridBand, cells: string[]): string[] {
	return sectionXml('Band', cells, ` id="${band}"`);
}

export function insertBandCells(xml: string, format: GridFormat, band: GridBand, cells: string[]) {
	if (!cells.length) {
		return [];
	}
	const parent = childPath(xml, format.path, 'Band', band);
	return parent ? insertChildren(xml, parent, 'Band', cells)
		: insertChildren(xml, format.path, 'Format', gridBandXml(band, cells));
}
