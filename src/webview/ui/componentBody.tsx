import type { CSSProperties } from 'react';
import { listFields } from './componentTools';

const itemLimit = 50;

function GridBody({ element }: { element: Element }) {
	const format = element.querySelector('Formats > Format[id="default"]') ?? element.querySelector('Formats > Format');
	if (!format) {
		return null;
	}
	const columns = [...format.querySelectorAll('Columns > Column')];
	const rows = [...format.querySelectorAll('Rows > Row')];
	return (
		<table>
			<colgroup>
				{columns.map((col, i) => <col key={i} style={{ width: Number(col.getAttribute('size')) || 80 }} />)}
			</colgroup>
			<tbody>
				{rows.map((row, index) => {
					const bandId = row.getAttribute('band') || 'body';
					const band = [...format.querySelectorAll('Band')].find(node => node.id === bandId);
					const cells = [...(band?.children ?? [])];
					return (
						<tr key={index} style={{ height: Number(row.getAttribute('size')) || 24 }}>
							{columns.map((_, column) => {
								const value = cells.find(cell => Number(cell.getAttribute('col')) === column)?.getAttribute('text');
								return <td key={column}>{value?.startsWith('bind:') ? '' : value}</td>;
							})}
						</tr>
					);
				})}
			</tbody>
		</table>
	);
}

// Captions stored in the form, either in the component or in Objects.
function listItems(element: Element) {
	const id = element.getAttribute('innerdataset') ?? '';
	const caption = element.getAttribute(element.tagName === 'Menu' ? 'captioncolumn' : 'datacolumn');
	const dataset = element.querySelector(':scope > Dataset')
		?? [...element.closest('Form')!.querySelectorAll(':scope > Objects > Dataset')].find(node => node.id === id);
	if (!dataset || !caption) {
		return [];
	}
	return [...dataset.querySelectorAll(':scope > Rows > Row')].slice(0, itemLimit)
		.map(row => [...row.children].find(cell => cell.id === caption)?.textContent ?? '');
}

export function ComponentBody({ element, style }: { element: Element; style: CSSProperties }) {
	const type = element.tagName;
	const get = (name: string) => element.getAttribute(name) ?? '';
	if (type === 'Grid') {
		return <GridBody element={element} />;
	}
	if (type === 'ProgressBar') {
		const min = Number(get('min')) || 0;
		const max = Number(get('max')) || 100;
		const ratio = (Number(get('pos')) - min) / (max - min) * 100;
		return <span style={style}><b style={{ width: Math.min(100, Math.max(0, ratio || 0)) + '%' }} />{get('text')}</span>;
	}
	// A closed drop-down does not show its list.
	const items = type in listFields && !['Combo', 'MultiCombo', 'SelectField'].includes(type) ? listItems(element) : [];
	if (items.length) {
		return <span className="items" style={style}>{items.map((item, index) => <i key={index}>{item}</i>)}</span>;
	}
	const text = type === 'CheckBox' || type === 'GroupBox' ? get('text') : get('text') || get('value') || get('labeltext');
	const named = ['Radio', 'ListBox', 'CheckBoxSet', 'Menu', 'ImageViewer', 'WebBrowser', 'FileUpload', 'PopupDiv'].includes(type);
	return <span style={style}>{text || get('url') || (named ? get('image') || element.id : '')}</span>;
}
