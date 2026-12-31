import { datasetId } from '../../core/datasetId';
import type { CSSProperties } from 'react';
import { imageReference } from '../../core/designResources';
import { cardTypes, listFields, type Component } from './components';
import { datasetNodes, innerDataset, rowsOf } from './datasetTools';
import { GridBody, type GridOverlay } from './gridRenderer';

const itemLimit = 50;

function listRows(element: Element, id: string) {
	const dataset = innerDataset(element) ?? datasetNodes(element.closest('Form')!).find(node => node.id === datasetId(id));
	return dataset ? rowsOf(dataset) : [];
}

const cellText = (row: Element | undefined, column: string) => row && [...row.children].find(cell => cell.id === column)?.textContent;

// Captions stored in the form, either in the component or in Objects.
function listItems(element: Element) {
	const caption = element.getAttribute(element.tagName === 'Menu' ? 'captioncolumn' : 'datacolumn');
	return caption ? listRows(element, element.getAttribute('innerdataset') ?? '').slice(0, itemLimit).map(row => cellText(row, caption) ?? '') : [];
}

function comboCaption(element: Element, attrs: Record<string, string>) {
	const { innerdataset, codecolumn, datacolumn, value, index, displaynulltext, text } = attrs;
	if (!innerdataset && !element.querySelector(':scope > Dataset')) {
		return text || value || displaynulltext;
	}
	const rows = listRows(element, innerdataset ?? '');
	const code = codecolumn || datacolumn;
	const row = value === undefined ? rows[Number(index)] : rows.find(entry => cellText(entry, code) === value);
	return cellText(row, datacolumn || code) ?? value ?? displaynulltext;
}

export function ComponentBody({ item, style, grid, images }: { item: Component; style: CSSProperties; grid: GridOverlay; images: Record<string, string> }) {
	const { element, attrs } = item;
	const type = element.tagName;
	const get = (name: string) => attrs[name] ?? '';
	if (type === 'Grid') {
		return <GridBody item={item} {...grid} />;
	}
	if (cardTypes.includes(type)) {
		return <span className="card" style={style}><b>{type}</b><small>{element.id}</small></span>;
	}
	if (type === 'Panel') {
		return item.children.length ? null : <span style={style}>{element.id}</span>;
	}
	if ((type === 'Div' || type === 'PopupDiv') && item.children.length) {
		return null;
	}
	if (type === 'ImageViewer') {
		const ref = imageReference(get('image'));
		const source = Object.hasOwn(images, ref) && images[ref];
		if (source) {
			const stretch = get('stretch');
			return <img alt="" draggable={false} src={source} style={{ objectFit: stretch === 'fit' ? 'fill' : stretch === 'fixaspectratio' ? 'contain' : 'none' }} />;
		}
	}
	if (type === 'Combo') {
		return <span style={style}>{comboCaption(element, attrs)}</span>;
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
	return <span style={style}>{text || get('url') || (named ? element.id : '')}</span>;
}
