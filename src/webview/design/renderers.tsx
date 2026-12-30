import type { CSSProperties } from 'react';
import { cardTypes, listFields, type Component } from './components';
import { GridBody, type GridOverlay } from './gridRenderer';

const itemLimit = 50;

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

export function ComponentBody({ item, style, grid }: { item: Component; style: CSSProperties; grid: GridOverlay }) {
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
