import { datasetId } from '../../core/datasetId';
import { coordinates, referenceOf, validPosition } from '../../core/designEdit';
import { isEventName } from '../../core/eventHandler';
import { cellPositionAttributes, type GridBand } from '../../core/gridModel';
import { enumChoices, type MetaEnumValue, type MetaObject, type MetaProperty } from '../../core/metainfoTypes';
import type { DatasetSummary } from '../../core/protocol';
import { classesFor, type XcssFile } from '../../core/xcss';
import { parseTableTemplate } from '../../core/fluidLayout';
import { listFields, valueProperty } from './components';

type Attributes = Record<string, string>;

/** Where the selected Grid cells are, for the values that they can take. */
export interface CellContext {
	band: GridBand;
	/** Columns of the Dataset that the Grid shows. */
	bindColumns: string[];
	datasets: readonly DatasetSummary[];
}

/** A selected component or Grid cell, or the Form when nothing is selected. */
export interface Target {
	tag: string;
	attrs: Attributes;
	object?: MetaObject;
	datasets?: readonly DatasetSummary[];
	/** The Layout inside a Form or a container. Its own properties are listed with it. */
	layout?: { attrs: Attributes; object?: MetaObject };
}

export interface PropertyField {
	name: string;
	/** Empty when it is not written in the XML. */
	value: string;
	/** The selected components have different values. */
	mixed: boolean;
	fallback: string;
	edittype: string;
	description?: string;
	options?: string[];
	/** Shown, but changed by another command. */
	readonly?: boolean;
}

export interface PropertyGroup {
	name: string;
	fields: PropertyField[];
}

/** Shown in place of a value that differs between the selected components. */
export const mixedValue = '여러 값';

type Enums = Record<string, MetaEnumValue[]>;

const basic = '기본';
const etc = '기타';
const groupOrder = [basic, 'Action', 'Appearance', 'Position', 'Misc.', 'Information'];
const lastGroups = ['Accessibility', etc];
const cellBasics = ['text', 'expr', 'displaytype', 'edittype', 'cssclass', 'combodataset', 'combocodecol', 'combodatacol', 'suppress'];
const limits = ['minwidth', 'maxwidth', 'minheight', 'maxheight'];
const horizontal = ['left', 'width', 'right'];
const vertical = ['top', 'height', 'bottom'];

const styleGroups: [string, string[]][] = [
	['글자', ['color', 'font', 'textAlign', 'verticalAlign', 'textDecoration', 'wordWrap', 'letterSpacing', 'wordSpacing']],
	['배경', ['background']],
	['테두리', ['border', 'borderRadius', 'edge', 'boxShadow']],
	['여백', ['padding', 'textPadding']],
];
/** Style attributes that are offered while the SDK metadata is missing. */
const commonStyles = ['color', 'font', 'textAlign', 'verticalAlign', 'background', 'border', 'borderRadius', 'padding', 'opacity'];

/** What can be edited on a Layout, with the values that it takes while the SDK metadata is missing. */
const layoutOptions: Record<string, string[] | undefined> = {
	type: ['default', 'horizontal', 'vertical', 'table'], stepcount: undefined, horizontalgap: undefined, verticalgap: undefined, spacing: undefined,
	flexmainaxisalign: ['start', 'center', 'end', 'spacebetween', 'spacearound', 'spaceevenly'], flexcrossaxisalign: ['start', 'center', 'end'],
	flexwrap: ['nowrap', 'wrap'], tabletemplate: undefined, tabledirection: ['horizontal', 'vertical'],
};
export const layoutProperties = Object.keys(layoutOptions);

function layoutGroup({ attrs, object }: NonNullable<Target['layout']>, enums?: Enums): PropertyGroup {
	return { name: 'Layout', fields: layoutProperties.map(name => {
		const field = fieldOf(name, [{ tag: 'Layout', attrs, object }], enums);
		return { ...field, options: field.options?.length ? field.options : layoutOptions[name] };
	}) };
}

const isCoordinate = (name: string) => coordinates.some(key => key === name);
export const isEditableProperty = (property: MetaProperty) => !property.unused && !property.hidden && !property.deprecated && !property.readonly;

function stylesOf(object?: MetaObject) {
	return object?.properties.filter(property => property.group === 'Style' && isEditableProperty(property)).map(property => property.name) ?? commonStyles;
}

/** Attributes that connect a component to a list Dataset. The Dataset comes first. */
export function datasetFields(tag: string, object?: MetaObject) {
	if (!object?.properties.length) {
		const list = listFields[tag];
		return list ? [list.dataset, ...list.columns] : [];
	}
	const editable = object.properties.filter(isEditableProperty);
	const dataset = editable.find(p => p.edittype === 'InnerDatasetID' || p.edittype === 'DatasetID');
	return dataset ? [dataset.name, ...editable.filter(p => p.edittype === 'InnerColumnID').map(p => p.name)] : [];
}

// What people change most, in the order Studio users look for it.
function basicNames({ tag, attrs, object }: Target) {
	if (tag === 'Form') {
		return ['titletext', 'width', 'height', 'cssclass'];
	}
	const page = tag === 'Tabpage';
	const value = valueProperty(tag);
	const names = tag === 'Cell' ? cellBasics : [
		'id',
		...page ? [] : [...coordinates, ...limits].filter(name => attrs[name]),
		...page || tag === 'CheckBox' || tag === 'Combo' ? ['text'] : [],
		...value ? [value] : [],
		...['Div', 'PopupDiv', 'Tabpage', 'WebBrowser'].includes(tag) ? ['url'] : [],
		'cssclass', 'enable',
		...page ? [] : ['visible', 'taborder'],
	];
	const missing = new Set(object?.properties.filter(property => !isEditableProperty(property)).map(property => property.name));
	return names.filter(name => name === 'id' || name in attrs || !missing.has(name));
}

/** Property name to group name for everything the Property tab lists. */
function listed(target: Target) {
	const { tag, attrs, object } = target;
	const groups = new Map(basicNames(target).map(name => [name, basic]));
	const places = tag === 'Cell' ? cellPositionAttributes : [];
	const bindings = datasetFields(tag, object);
	for (const property of object?.properties ?? []) {
		if (bindings.includes(property.name)) {
			groups.set(property.name, 'Binding');
			continue;
		}
		if (isEditableProperty(property) && !groups.has(property.name) && !['Style', 'Binding'].includes(property.group) && ![...places, 'name'].includes(property.name)) {
			groups.set(property.name, property.group || etc);
		}
	}
	// The other tabs show these, so repeating them here would only be noise.
	const elsewhere = new Set(['id', 'xmlns', ...places, ...stylesOf(object), ...bindings]);
	for (const name of Object.keys(attrs)) {
		if (!groups.has(name) && !elsewhere.has(name) && !isEventName(name)) {
			groups.set(name, etc);
		}
	}
	return groups;
}

// One value for several components must not break a position.
function shareable(name: string, targets: Target[]) {
	return name !== 'id' && name !== 'taborder'
		&& (!isCoordinate(name) || targets.every(({ attrs }) => attrs[name] && !referenceOf(attrs[name])));
}

function shared(names: Iterable<string>, others: Target[], namesOf: (target: Target) => { has: (name: string) => boolean }) {
	const sets = others.map(namesOf);
	return [...names].filter(name => sets.every(set => set.has(name)));
}

function cellOptions(name: string, targets: Target[], { band, bindColumns, datasets }: CellContext) {
	switch (name) {
		case 'text':
			return band === 'body' && bindColumns.length ? bindColumns.map(column => 'bind:' + column) : undefined;
		case 'combodataset':
			return datasets.map(({ id }) => id);
		case 'combocodecol':
		case 'combodatacol': {
			const ids = new Set(targets.map(({ attrs }) => attrs.combodataset));
			return ids.size === 1 ? datasets.find(({ id }) => ids.has(id))?.columns : undefined;
		}
	}
}

function propertyOptions(property: MetaProperty, target: Target, enums?: Enums) {
	const { tag, attrs, object, datasets } = target;
	if (property.edittype === 'DatasetID' || property.edittype === 'InnerDatasetID') {
		return datasets?.map(dataset => dataset.id);
	}
	if (property.edittype === 'InnerColumnID') {
		const [field] = datasetFields(tag, object);
		return datasets?.find(dataset => dataset.id === datasetId(attrs[field]))?.columns;
	}
	if (!property.enuminfo || !enums) {
		return undefined;
	}
	const value = attrs[property.name] ?? '';
	const { prefix, choices } = enumChoices(property, enums, value);
	const options = choices?.map(option => prefix + option.name);
	if (value && (property.composit || (property.enuminfo2 && !prefix))) {
		const next = value + (property.delimiter || ' ');
		const additional = enumChoices(property, enums, next).choices?.map(option => next + option.name) ?? [];
		return [...options ?? [], ...additional];
	}
	return options;
}

function fieldOf(name: string, targets: Target[], enums?: Enums, cell?: CellContext): PropertyField {
	const property = targets[0].object?.properties.find(entry => entry.name === name);
	const values = new Set(targets.map(({ attrs }) => attrs[name] ?? ''));
	const yesNo = property ? property.edittype === 'Boolean' : name === 'enable' || name === 'visible';
	return {
		name,
		value: values.size === 1 ? [...values][0] : '',
		mixed: values.size > 1,
		fallback: property?.defaultvalue || (name === 'enable' || name === 'visible' ? 'true' : ''),
		edittype: property?.edittype ?? '',
		description: property?.description || undefined,
		options: (cell && cellOptions(name, targets, cell)) ?? (yesNo ? ['true', 'false']
			: property ? propertyOptions(property, targets[0], enums) : undefined),
	};
}

/** Rows of the Property tab. Several targets only show what they have in common. */
export function propertyGroups(targets: Target[], enums?: Enums, cell?: CellContext): PropertyGroup[] {
	const [first, ...others] = targets;
	const groups = listed(first);
	const names = shared(groups.keys(), others, listed).filter(name => !others.length || shareable(name, targets));
	const byGroup = new Map<string, string[]>();
	for (const name of names) {
		const group = groups.get(name)!;
		byGroup.set(group, [...byGroup.get(group) ?? [], name]);
	}
	const rank = (name: string) => groupOrder.includes(name) ? groupOrder.indexOf(name)
		: groupOrder.length + 1 + lastGroups.indexOf(name);
	const result = [...byGroup].sort(([a], [b]) => rank(a) - rank(b)).map(([name, members]) => ({
		name,
		fields: (name === basic ? members : members.sort((a, b) => a.localeCompare(b)))
			.map(member => fieldOf(member, targets, enums, cell)),
	}));
	if (first.layout && !others.length) {
		result.splice(1, 0, layoutGroup(first.layout, enums));
	}
	return result;
}

function layoutProblem(name: string, value: string) {
	if (name === 'type') {
		return !value || layoutOptions.type!.includes(value) ? undefined : '목록에 있는 값을 골라 주세요.';
	}
	if (name === 'stepcount') {
		return /^\d*$/.test(value) ? undefined : '숫자를 입력해 주세요.';
	}
	return name === 'tabletemplate' && value && !parseTableTemplate(value) ? '행과 열의 크기를 입력해 주세요. 예: 1* 40px / 50% 1*' : undefined;
}

/** Rows of the Style tab. */
export function styleFields(targets: Target[], enums?: Enums): PropertyGroup[] {
	const [first, ...others] = targets;
	const names = shared(stylesOf(first.object), others, ({ object }) => new Set(stylesOf(object)));
	const known = styleGroups.flatMap(([, members]) => members);
	const groups = [...styleGroups, [etc, names.filter(name => !known.includes(name))] as const];
	return groups.map(([name, members]) => ({
		name, fields: members.filter(member => names.includes(member)).map(member => fieldOf(member, targets, enums)),
	})).filter(group => group.fields.length);
}

/** Parts of a Grid are described in the SDK, and named in XCSS, as these controls. */
export const gridControls: Record<string, string | undefined> = {
	Cell: 'GridCellControl', Column: 'GridColumnControl', Row: 'GridRowControl', Band: 'GridBandControl',
};

const contentsOrder = [basic, 'Information', 'Action', 'Appearance', 'Position', 'Misc.', 'Style'];
const contentsStyles = [...commonStyles, 'wordWrap'];
/** What each part of a Grid offers while the SDK metadata is missing. */
const contentsBasics: Record<string, string[]> = {
	Cell: [...cellBasics, 'tooltiptext', ...contentsStyles], Column: ['band', 'size'], Row: ['size'], Band: ['cssclass', 'tooltiptext', ...contentsStyles],
};
const contentsReadonly: Record<string, readonly string[]> = { Cell: cellPositionAttributes, Column: [], Row: ['band'], Band: [] };

/** Rows of the Grid Contents Editor: every SDK group of a Cell, Column, Row or Band in one list, like Studio. */
export function contentsGroups(targets: Target[], enums?: Enums, cell?: CellContext): PropertyGroup[] {
	const [{ tag, object }] = targets;
	const fixed = contentsReadonly[tag];
	const groupOf = new Map(object?.properties.map(property => [property.name, property.group || etc]));
	const names = new Set([
		...object?.properties.filter(isEditableProperty).map(property => property.name) ?? contentsBasics[tag],
		...fixed, ...targets.flatMap(({ attrs }) => Object.keys(attrs)),
	]);
	names.delete('id');
	const groups = new Map<string, PropertyField[]>();
	for (const name of [...names].sort((a, b) => a.localeCompare(b))) {
		const group = tag === 'Column' || tag === 'Row' ? basic : fixed.includes(name) ? 'Position'
			: groupOf.get(name) ?? (contentsStyles.includes(name) ? 'Style' : contentsBasics[tag].includes(name) ? basic : etc);
		const field = fieldOf(name, targets, enums, cell);
		if (tag === 'Column' && name === 'band') {
			field.options = ['left', 'body', 'right'];
		}
		field.readonly = fixed.includes(name) || (tag === 'Row' && name !== 'size');
		groups.set(group, [...groups.get(group) ?? [], field]);
	}
	const rank = (name: string) => contentsOrder.includes(name) ? contentsOrder.indexOf(name)
		: contentsOrder.length + 1 + lastGroups.indexOf(name);
	return [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)).map(([name, fields]) => ({ name, fields }));
}

/** Name of a type in XCSS selectors. */
export const styleType = (tag: string) => gridControls[tag] ?? tag;

/** Classes that every selected type can use. */
export function sharedClasses(files: readonly XcssFile[], targets: Target[]) {
	const [first, ...others] = [...new Set(targets.map(({ tag }) => styleType(tag)))].map(type => classesFor(files, type));
	return first.filter(name => others.every(names => names.includes(name)));
}

/** Why a value cannot be saved. An empty value removes the attribute. */
export function propertyProblem(name: string, value: string, targets: Target[]): string | undefined {
	if (targets[0].tag === 'Form' && (name === 'width' || name === 'height')) {
		return Number(value) > 0 && Number.isFinite(Number(value)) ? undefined : '0보다 큰 숫자를 입력해 주세요.';
	}
	if (targets[0].layout && layoutProperties.includes(name)) {
		return layoutProblem(name, value);
	}
	if (name === 'taborder') {
		return /^\d*$/.test(value) ? undefined : '숫자를 입력해 주세요.';
	}
	if (!isCoordinate(name)) {
		return undefined;
	}
	const axis = horizontal.includes(name) ? horizontal : vertical;
	if (!value) {
		const others = axis.filter(key => key !== name);
		return targets.every(({ attrs }) => others.every(key => attrs[key])) ? undefined
			: axis.join(', ') + ' 중 두 개는 있어야 합니다.';
	}
	if (targets.length > 1 && referenceOf(value)) {
		return '여러 개를 함께 바꿀 때는 다른 컴포넌트를 기준으로 한 좌표를 쓸 수 없습니다.';
	}
	return validPosition(value) ? undefined : '올바른 좌표를 입력해 주세요. 예: 10, 50%, Button00:10';
}
