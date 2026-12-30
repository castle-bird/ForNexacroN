// Adapted from ForWebsquare5 2d25d28 (src/webview/ui/stylePane.tsx).
import { useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import type { MetaEnumValue } from '../../core/metainfoTypes';
import { classNames, matchStyles, propertyOf, type StyleMatch, type XcssFile } from '../../core/xcss';
import { mixedValue, sharedClasses, styleFields, styleType, type PropertyField, type Target } from '../design/propertyModel';
import { openFile } from '../navigation';
import { ValueCell } from './valueCell';

type Change = (values: Record<string, string | undefined>) => void;

const aligns: Record<string, { value: string; label: string; bars: [x: number, y: number, width: number][] }[]> = {
	textAlign: [
		{ value: 'left', label: '왼쪽 정렬', bars: [[0, 1, 12], [0, 4.75, 8], [0, 8.5, 10]] },
		{ value: 'center', label: '가운데 정렬', bars: [[0.5, 1, 12], [2.5, 4.75, 8], [1.5, 8.5, 10]] },
		{ value: 'right', label: '오른쪽 정렬', bars: [[1, 1, 12], [5, 4.75, 8], [3, 8.5, 10]] },
	],
	verticalAlign: [
		{ value: 'top', label: '위쪽 정렬', bars: [[0, 0, 13], [3, 3, 7], [3, 6, 7]] },
		{ value: 'middle', label: '가운데 정렬', bars: [[3, 1.75, 7], [0, 4.75, 13], [3, 7.75, 7]] },
		{ value: 'bottom', label: '아래쪽 정렬', bars: [[3, 3.5, 7], [3, 6.5, 7], [0, 9.5, 13]] },
	],
};
const wide = new Set(['font', 'background', 'border', 'boxShadow']);

// The picker only accepts #rrggbb, so let the browser resolve names such as `red`.
function toHex(value: string) {
	const context = document.createElement('canvas').getContext('2d')!;
	context.fillStyle = '#000000';
	context.fillStyle = value;
	return context.fillStyle.startsWith('#') ? context.fillStyle : '#000000';
}

function Swatch({ name, value, theme, commit }: { name: string; value: string; theme: string; commit: (value: string) => void }) {
	const shown = value || theme;
	return (
		<input type="color" className={clsx('style-swatch', { 'is-inherited': !value })} aria-label={name + ' 색 선택'} title="색을 고릅니다."
			key={shown} defaultValue={toHex(shown)} ref={node => {
				// React reports every pointer move as a change. Save once, when the picker closes.
				const save = () => node && commit(node.value);
				node?.addEventListener('change', save);
				return () => node?.removeEventListener('change', save);
			}} />
	);
}

function Align({ name, value, theme, commit }: { name: string; value: string; theme: string; commit: (value: string) => void }) {
	return (
		<div className="style-align" role="group" aria-label={name}>
			{aligns[name].map(option => (
				<button key={option.value} type="button" title={option.label} aria-label={option.value} aria-pressed={value === option.value}
					className={clsx('style-align-btn', { active: value === option.value, inherited: !value && theme === option.value })}
					onClick={() => commit(value === option.value ? '' : option.value)}>
					<svg width="13" height="11" viewBox="0 0 13 11" aria-hidden="true">
						{option.bars.map(([x, y, width]) => <rect key={y} x={x} y={y} width={width} height="1.5" />)}
					</svg>
				</button>
			))}
		</div>
	);
}

function StyleField({ field, theme, change }: { field: PropertyField; theme: string; change: Change }) {
	const { name, value, mixed, edittype, options, description } = field;
	const commit = (next: string) => change({ [name]: next || undefined });
	const color = edittype === 'Color' || name === 'color' || name === 'background';
	const known = !value || aligns[name]?.some(option => option.value === value);
	return (
		<div className={clsx('style-field', { 'is-set': value || mixed, wide: wide.has(name) })}>
			<span className="style-field-label" title={description}>{name}</span>
			<div className="style-row">
				{/* A background can also be an image or a gradient. */}
				{color && (!value || CSS.supports('color', value)) && <Swatch name={name} value={value} theme={theme} commit={commit} />}
				{aligns[name] && known ? <Align name={name} value={value} theme={theme} commit={commit} /> : (
					<ValueCell className="style-ctl" label={name} value={value} placeholder={mixed ? mixedValue : theme} options={options} commit={commit} />
				)}
				{(value || mixed) && (
					<button type="button" className="icon style-prop-clear codicon codicon-discard" title="지우고 테마 값을 사용합니다."
						aria-label={name + ' 지우기'} onClick={() => commit('')} />
				)}
			</div>
		</div>
	);
}

function Section({ title, start = true, children }: { title: string; start?: boolean; children: ReactNode }) {
	const [open, setOpen] = useState(start);
	return (
		<section className={clsx('style-section', { collapsed: !open })}>
			<div className="style-section-head">
				<button type="button" className="style-section-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
					<span className={clsx('chevron codicon', open ? 'codicon-chevron-down' : 'codicon-chevron-right')} />
					<span>{title}</span>
				</button>
			</div>
			{open && <div className="style-section-body">{children}</div>}
		</section>
	);
}

/** Marks the declarations that a stronger rule of the same part and state, or the component itself, replaces. */
function withOverrides(matches: StyleMatch[], attrs: Record<string, string>) {
	const taken = new Set(Object.keys(attrs).filter(name => attrs[name]).map(name => '::' + name));
	return matches.map(match => {
		const keyOf = (name: string) => match.part + ':' + match.state + ':' + propertyOf(name);
		const declarations = match.values.map(([name, value]) => ({ name, value, overridden: taken.has(keyOf(name)) }));
		match.values.forEach(([name]) => taken.add(keyOf(name)));
		return { ...match, declarations };
	});
}

function Rules({ matches }: { matches: ReturnType<typeof withOverrides> }) {
	return (
		<div className="style-css-list">
			{matches.map((match, index) => (
				<div key={index} className="style-css-rule">
					<div className="style-css-head">
						<span className="style-css-sel" title={match.selector}>{match.selector}</span>
						<button type="button" className="style-css-link" title={match.uri + '의 ' + match.line + '번째 줄로 이동합니다.'}
							onClick={() => openFile(match.uri, match.line)}>
							{match.uri.slice(match.uri.lastIndexOf('/') + 1).replace(/^.*::/, '')}:{match.line}
						</button>
					</div>
					{match.declarations.length > 0 && (
						<div className="style-css-decls">
							{match.declarations.map(({ name, value, overridden }, position) => (
								<div key={position} className={clsx('style-css-decl', { overridden })}>
									<span className="style-css-prop">{name}</span>: <span className="style-css-val">{value}</span>;
								</div>
							))}
						</div>
					)}
				</div>
			))}
		</div>
	);
}

export function StylePanel({ target, targets, enums, files, change }: {
	target: string;
	targets: Target[];
	enums?: Record<string, MetaEnumValue[]>;
	files: readonly XcssFile[];
	change: Change;
}) {
	const [{ tag, attrs }] = targets;
	const single = targets.length === 1;
	const classes = [...new Set(targets.map(target => target.attrs.cssclass ?? ''))];
	const matches = single ? withOverrides(matchStyles(files, styleType(tag), classNames(attrs.cssclass)), attrs) : [];
	const theme = new Map<string, string>();
	for (const [name, value] of matches.filter(match => !match.part && !match.state).flatMap(match => match.values)) {
		if (!theme.has(propertyOf(name))) {
			theme.set(propertyOf(name), value);
		}
	}
	const own = matches.filter(match => !match.part);
	const parts = matches.filter(match => match.part);
	return (
		<div className="style-pane">
			<div className={clsx('style-field style-class', { 'is-set': classes.some(Boolean) })}>
				<span className="style-field-label">cssclass</span>
				<ValueCell key={target} className="style-ctl" label="cssclass" value={classes.length === 1 ? classes[0] : ''} words options={sharedClasses(files, targets)}
					placeholder={classes.length > 1 ? mixedValue : undefined} commit={value => change({ cssclass: value || undefined })} />
			</div>
			{styleFields(targets, enums).map(group => (
				<Section key={group.name} title={group.name}>
					<div className="style-grid">
						{group.fields.map(field => <StyleField key={target + field.name} field={field} theme={theme.get(field.name) ?? ''} change={change} />)}
					</div>
				</Section>
			))}
			{single && (
				<Section title={'적용되는 XCSS 규칙 ' + own.length}>
					{own.length ? <Rules matches={own} />
						: <p className="style-css-empty">{files.length ? (tag === 'Cell' ? '이 셀' : '이 컴포넌트') + '에 적용되는 규칙이 없습니다.' : '프로젝트의 테마 파일을 찾지 못했습니다.'}</p>}
				</Section>
			)}
			{parts.length > 0 && <Section title={'내부 요소 규칙 ' + parts.length} start={false}><Rules matches={parts} /></Section>}
		</div>
	);
}
