import { encodeAttribute } from './designEdit';
import { gridBands } from './gridModel';
import { gridBandXml, gridCellXml, gridRowXml, sectionXml } from './gridXml';

export interface GridCreateOptions {
	columns: number;
	headRows: number;
	bodyRows: number;
	summaryRows: number;
	datasetId?: string;
	datasetColumns?: readonly string[];
	columnWidth?: number;
}

export function validateGridCreate(options: GridCreateOptions): string | undefined {
	const { columns, headRows, bodyRows, summaryRows } = options;
	if (!Number.isInteger(columns) || columns < 1 || columns > 100) {
		return '열 개수는 1개에서 100개 사이의 정수로 입력해 주세요.';
	}
	if ([headRows, bodyRows, summaryRows].some(count => !Number.isInteger(count) || count < 0 || count > 10)) {
		return '밴드별 행 개수는 0개에서 10개 사이의 정수로 입력해 주세요.';
	}
	if (headRows + bodyRows + summaryRows === 0) {
		return '행을 한 개 이상 추가해 주세요.';
	}
}

export function gridFormatXml(id: string, options: GridCreateOptions): string[] {
	const columns = Array.from({ length: options.columns }, () => `<Column size="${options.columnWidth ?? 80}"/>`);
	const rows: string[] = [];
	const bands: string[] = [];
	for (const band of gridBands) {
		const count = options[`${band}Rows`];
		if (!count) {
			continue;
		}
		const cells: string[] = [];
		for (let row = 0; row < count; row++) {
			rows.push(gridRowXml(band, band === 'head' ? 28 : 24));
			for (let col = 0; col < columns.length; col++) {
				const name = options.datasetColumns?.[col];
				const text = row === 0 && band === 'head' ? name ?? `Column${col}`
					: row === 0 && band === 'body' && name !== undefined ? `bind:${name}` : undefined;
				cells.push(gridCellXml(col, row, text));
			}
		}
		bands.push(...gridBandXml(band, cells));
	}
	return sectionXml('Format', [...sectionXml('Columns', columns), ...sectionXml('Rows', rows), ...bands],
		` id="${encodeAttribute(id)}"`);
}

export function buildGridXml(
	id: string, taborder: string, rect: { x: number; y: number; width: number; height: number }, options: GridCreateOptions,
): string {
	const problem = validateGridCreate(options);
	if (problem) {
		throw new Error(problem);
	}
	const { x, y, width, height } = rect;
	const bind = options.datasetId ? ` binddataset="${encodeAttribute(options.datasetId)}"` : '';
	const attrs = ` id="${encodeAttribute(id)}" taborder="${encodeAttribute(taborder)}"` +
		` left="${x}" top="${y}" width="${width}" height="${height}"${bind}`;
	const formats = sectionXml('Formats', gridFormatXml('default', options));
	return sectionXml('Grid', formats, attrs).join('\n');
}
