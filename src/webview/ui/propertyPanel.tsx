import { useState } from 'react';
import { coordinates, validPosition } from '../../core/designEdit';
import { isFileUri } from '../../core/definition';
import type { MetaEnumValue, MetaObject } from '../../core/metainfoTypes';
import { valueProperty, type Component } from '../design/components';
import { idProblem, memberIdProblem } from '../design/datasetTools';
import { Choice, TextField } from './fields';

function renameProblem({ element }: Component, id: string) {
	const siblings = element.parentElement!;
	// A Tabpage only has to be unique in its Tab.
	return element.tagName === 'Tabpage'
		? idProblem(id, [...siblings.children].map(node => node.id))
		: memberIdProblem(siblings.parentElement!.parentElement!, id);
}

export function PropertyPanel({ item, object, enums, change, rename, addPage, open }: {
	item: Component;
	object?: MetaObject;
	enums?: Record<string, MetaEnumValue[]>;
	change: (values: Record<string, string | undefined>) => void;
	rename: (id: string) => void;
	addPage: () => void;
	open: (uri: string) => void;
}) {
	const [query, setQuery] = useState('');
	const [all, setAll] = useState(false);
	const { element } = item;
	const type = element.tagName;
	const page = type === 'Tabpage';
	const main = page || type === 'CheckBox' || type === 'Combo' ? 'text' : valueProperty(type);
	const fields: string[] = [
		...page ? [] : coordinates.filter(key => item.attrs[key]),
		...main ? [main] : [],
		...['Div', 'PopupDiv', 'Tabpage', 'WebBrowser'].includes(type) ? ['url'] : [],
		'cssclass', 'enable', ...page ? [] : ['taborder'],
	];
	const filter = query.trim().toLowerCase();
	const rest = (object?.properties ?? []).filter(entry =>
		!fields.includes(entry.name) && !['id', 'name'].includes(entry.name)
		&& !['Style', 'Position', 'Binding'].includes(entry.group)
		&& !entry.unused && !entry.hidden && !entry.deprecated && !entry.readonly);
	const shown = rest.filter(({ name, description }) => filter
		? (name + ' ' + description).toLowerCase().includes(filter)
		: all || element.hasAttribute(name))
		.sort((a, b) => a.name.localeCompare(b.name));
	return (
		<aside className="fnx-properties">
			<div className="fnx-property-type">{type} · {element.id}</div>
			<label>
				<span>id</span>
				<TextField label="id" value={element.id} commit={rename} validate={id => renameProblem(item, id)} />
			</label>
			{fields.map(name => {
				const value = element.getAttribute(name) ?? '';
				const coordinate = coordinates.some(key => key === name);
				return (
					<label key={name}>
						<span>{name}</span>
						{name === 'enable' ? (
							<select aria-label={name} value={value || 'true'} onChange={event => change({ enable: event.target.value })}>
								<option>true</option>
								<option>false</option>
							</select>
						) : (
							<span className="fnx-style-field">
								<TextField label={name} value={value} commit={next => change({ [name]: next })}
									validate={next => (coordinate && !validPosition(next)) || (name === 'taborder' && !/^\d+$/.test(next))
										? '올바른 값을 입력해 주세요.' : undefined} />
								{name === 'url' && isFileUri(value) && (
									<button type="button" className="fnx-mini-btn" onClick={() => open(value)}>열기</button>
								)}
							</span>
						)}
					</label>
				);
			})}
			{type === 'Tab' && <button type="button" className="fnx-tool-btn fnx-bind-add" onClick={addPage}>+ Tabpage</button>}
			{rest.length > 0 && (
				<>
					<div className="fnx-property-search">
						<input aria-label="속성 검색" placeholder={'다른 속성 ' + rest.length + '개 검색'} value={query}
							onChange={event => setQuery(event.target.value)} />
						<button type="button" className="fnx-mini-btn" aria-pressed={all} onClick={() => setAll(!all)}>
							{all ? '접기' : '모두 보기'}
						</button>
					</div>
					{shown.map(({ name, edittype, enuminfo, defaultvalue, description }) => {
						const value = element.getAttribute(name) ?? '';
						const options = edittype === 'Boolean' ? ['true', 'false']
							: enuminfo && enums?.[enuminfo]?.map(option => option.name).filter(Boolean);
						const commit = (next: string) => change({ [name]: next || undefined });
						return (
							<label key={name} title={description}>
								<span data-set={!!value}>{name}</span>
								{options
									? <Choice label={name} value={value} options={options} empty={defaultvalue ? '기본: ' + defaultvalue : '기본'} commit={commit} />
									: <TextField label={name} value={value} placeholder={defaultvalue} commit={commit} />}
							</label>
						);
					})}
					{filter && !shown.length && <p className="fnx-api-empty">검색 결과가 없습니다.</p>}
				</>
			)}
		</aside>
	);
}
