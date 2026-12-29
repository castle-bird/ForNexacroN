import type { MetaEnumValue, MetaObject } from '../../core/metainfoTypes';
import { classesFor, classNames, matchStyles, propertyOf, type StyleMatch, type XcssFile } from '../../core/xcss';
import type { Component } from '../design/components';
import { Choice, TextField } from './fields';

const common = ['background', 'color', 'font', 'border', 'borderRadius', 'padding', 'textAlign', 'verticalAlign', 'opacity'];

// The picker only accepts #rrggbb, so let the browser resolve names such as `red`.
function toHex(value: string) {
	const context = document.createElement('canvas').getContext('2d')!;
	context.fillStyle = '#000000';
	context.fillStyle = value;
	return context.fillStyle.startsWith('#') ? context.fillStyle : '#000000';
}

function ColorPicker({ label, value, commit }: { label: string; value: string; commit: (value: string) => void }) {
	return (
		<input type="color" aria-label={label} key={value} defaultValue={toHex(value)} ref={node => {
			// React reports every pointer move as a change. Save once, when the picker closes.
			const save = () => node && commit(node.value);
			node?.addEventListener('change', save);
			return () => node?.removeEventListener('change', save);
		}} />
	);
}

function Rule({ match, open }: { match: StyleMatch; open: (uri: string, line: number) => void }) {
	const file = match.uri.slice(match.uri.lastIndexOf('/') + 1).replace(/^.*::/, '');
	return (
		<button type="button" title={match.uri + '의 ' + match.line + '번째 줄로 이동'} onClick={() => open(match.uri, match.line)}>
			<span>{match.part || '컴포넌트'}{match.state && <b>{match.state}</b>}<small>{file}:{match.line}</small></span>
			<code>{match.values.map(([name, value]) => name + ': ' + value).join('\n') || '(비어 있음)'}</code>
		</button>
	);
}

export function StylePanel({ item, object, enums, files, change, open }: {
	item: Component;
	object?: MetaObject;
	enums?: Record<string, MetaEnumValue[]>;
	files: readonly XcssFile[];
	change: (values: Record<string, string | undefined>) => void;
	open: (uri: string, line: number) => void;
}) {
	const { element } = item;
	const type = element.tagName;
	const matches = matchStyles(files, type, classNames(element.getAttribute('cssclass')));
	const inherited = new Map<string, string>();
	for (const [name, value] of matches.filter(match => !match.part && !match.state).flatMap(match => match.values)) {
		if (!inherited.has(propertyOf(name))) {
			inherited.set(propertyOf(name), value);
		}
	}
	const styles = object?.properties.filter(entry =>
		entry.group === 'Style' && !entry.unused && !entry.hidden && !entry.deprecated && !entry.readonly)
		?? common.map(name => ({ name, edittype: '', enuminfo: undefined, description: '' }));
	const rank = (name: string) => common.includes(name) ? common.indexOf(name) : common.length;
	const sorted = [...styles].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
	const own = matches.filter(match => !match.part);
	const parts = matches.filter(match => match.part);
	return (
		<div className="fnx-properties fnx-styles">
			<div className="fnx-property-type">{type} · {element.id}</div>
			<label>
				<span>cssclass</span>
				<TextField label="cssclass" value={element.getAttribute('cssclass') ?? ''} list="fnx-css-classes"
					commit={value => change({ cssclass: value || undefined })} />
			</label>
			<datalist id="fnx-css-classes">{classesFor(files, type).map(name => <option key={name} value={name} />)}</datalist>
			{sorted.map(({ name, edittype, enuminfo, description }) => {
				const value = element.getAttribute(name) ?? '';
				const theme = inherited.get(name) ?? '';
				const options = enuminfo && enums?.[enuminfo];
				const commit = (next: string) => change({ [name]: next || undefined });
				return (
					<label key={name} title={description}>
						<span data-set={!!value}>{name}</span>
						{options ? (
							<Choice label={name} value={value} options={options.map(option => option.name).filter(Boolean)}
								empty={theme ? '테마: ' + theme : '기본'} commit={commit} />
						) : (
							<span className="fnx-style-field">
								{edittype === 'Color' && <ColorPicker label={name + ' 색 선택'} value={value || theme} commit={commit} />}
								<TextField label={name} value={value} placeholder={theme} commit={commit} />
							</span>
						)}
					</label>
				);
			})}
			<h3>적용되는 XCSS 규칙 {own.length}</h3>
			{own.map((match, index) => <Rule key={index} match={match} open={open} />)}
			{!own.length && <p className="fnx-api-empty">{files.length ? '이 컴포넌트에 적용되는 규칙이 없습니다.' : '프로젝트의 테마 파일을 찾지 못했습니다.'}</p>}
			{parts.length > 0 && (
				<details>
					<summary>내부 요소 규칙 {parts.length}</summary>
					{parts.map((match, index) => <Rule key={index} match={match} open={open} />)}
				</details>
			)}
		</div>
	);
}
