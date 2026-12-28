import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type PointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { layoutRects, type Rect } from '../../core/layout';
import { coordinates, positionChanges, validPosition } from '../../core/designEdit';
import type { CodeEditorHandle } from '../editor/codeEditor';

interface Component {
	key: string;
	element: Element;
	rect: Rect;
	children: Component[];
	parent: { width: number; height: number };
	siblings: Map<string, Rect>;
	attrs: Record<string, string>;
}

function components(parent: Element, width: number, height: number, warnings: Set<string>, path: string): Component[] {
	const layout = parent.querySelector(':scope > Layouts > Layout:not([name]), :scope > Layouts > Layout[name=""]')
		?? parent.querySelector(':scope > Layouts > Layout');
	if (!layout) {
		return [];
	}
	const nodes = [...layout.children].filter(node => node.hasAttribute('id'));
	const attributes = nodes.map(node => Object.fromEntries([...node.attributes].map(attr => [attr.name, attr.value])));
	const rects = layoutRects(attributes, width, height, warnings);
	const siblings = new Map(nodes.map((node, i) => [node.id, rects[i]]));
	return nodes.map((element, index) => {
		const rect = rects[index];
		const key = path + '/' + element.id;
		const children = element.tagName === 'Div' ? components(element, rect.width, rect.height, warnings, key) : [];
		return { key, element, rect, children, siblings, parent: { width, height }, attrs: attributes[index] };
	});
}

function parseForm(text: string) {
	const xml = new DOMParser().parseFromString(text, 'application/xml');
	const form = xml.querySelector('FDL > Form');
	if (!form || xml.doctype || xml.querySelector('parsererror')) {
		return;
	}
	const layout = form.querySelector(':scope > Layouts > Layout');
	const width = Number(form.getAttribute('width') || layout?.getAttribute('width'));
	const height = Number(form.getAttribute('height') || layout?.getAttribute('height'));
	if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
		return;
	}
	const warnings = new Set<string>();
	const items = components(form, width, height, warnings, form.id);
	// Expand the scrollable workspace without changing the Form's coordinate system.
	const bounds = { left: 0, top: 0, right: width, bottom: height };
	function includeChildren(children: Component[], x: number, y: number) {
		for (const { rect, element, children: nested } of children) {
			if (element.getAttribute('visible') === 'false') {
				continue;
			}
			const left = x + rect.x;
			const top = y + rect.y;
			bounds.left = Math.min(bounds.left, left);
			bounds.top = Math.min(bounds.top, top);
			bounds.right = Math.max(bounds.right, left + rect.width);
			bounds.bottom = Math.max(bounds.bottom, top + rect.height);
			includeChildren(nested, left, top);
		}
	}
	includeChildren(items, 0, 0);
	return { id: form.id, width, height, items, warnings, bounds };
}

const baseStyles = [
	':host { display:block; color-scheme:light; color:#25292f; font:13px "Malgun Gothic",sans-serif }',
	'.Form { position:relative; background:white }',
	'.Button { background:linear-gradient(#fff,#e8edf3); border:1px solid #acb5bf; border-radius:3px }',
	'.Edit,.Grid { background:white; border:1px solid #adb6c1 }',
	'.Edit,.Static { padding:0 4px }',
	'.Div { outline:1px dashed #9ea8b4; outline-offset:-1px }',
	'.placeholder { background:#eef3f8; color:#556579; border:1px dashed #8094ab }',
].join('\n');

const canvasStyles = [
	'#nexacontainer { position:relative; box-sizing:border-box }',
	'#nexacontainer [data-component] { position:absolute; box-sizing:border-box; overflow:hidden; cursor:default; white-space:pre }',
	'#nexacontainer, #nexacontainer .Div[data-component] { overflow:visible !important }',
	'[data-component]:hover { outline:1px solid #56a1ec; outline-offset:-1px }',
	'[data-component][aria-pressed=true] { outline:2px solid #0078d4; outline-offset:-2px }',
	'[data-component] > span { display:flex; align-items:center; height:100%; overflow:hidden }',
	'.Button > span,.placeholder > span { justify-content:center }',
	'.Grid table { width:100%; border-collapse:collapse; table-layout:fixed; font:inherit }',
	'.Grid td { border:1px solid #c8d0da; padding:0 5px; overflow:hidden; white-space:nowrap }',
	'.Grid tr:first-child { background:#edf1f6 }',
	'#nexacontainer [data-movable=true] { cursor:move; user-select:none; touch-action:none }',
	'#nexacontainer [data-handle] { position:absolute; width:8px; height:8px; background:#0078d4; border:1px solid white; z-index:2; box-sizing:border-box }',
].join('\n');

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

interface Drag {
	item: Component;
	handle: string;
	x: number;
	y: number;
	rect: Rect;
}

function findItem(items: Component[], key?: string): Component | undefined {
	for (const item of items) {
		const found = item.key === key ? item : findItem(item.children, key);
		if (found) {
			return found;
		}
	}
}

const supportedTypes = new Set(['Button', 'Static', 'Edit', 'Div', 'Grid']);

function movable(item: Component) {
	const { attrs } = item;
	return supportedTypes.has(item.element.tagName)
		&& [attrs.left, attrs.width, attrs.right].filter(Boolean).length === 2
		&& [attrs.top, attrs.height, attrs.bottom].filter(Boolean).length === 2
		&& coordinates.every(key => !attrs[key] || validPosition(attrs[key]));
}

function resize(drag: Drag, dx: number, dy: number): Rect {
	const { item, handle } = drag;
	const { x, y, width, height } = item.rect;
	if (!handle) {
		return { x: x + dx, y: y + dy, width, height };
	}
	const left = handle.includes('w') ? Math.min(dx, width - 1) : 0;
	const top = handle.includes('n') ? Math.min(dy, height - 1) : 0;
	return {
		x: x + left,
		y: y + top,
		width: Math.max(1, width - left + (handle.includes('e') ? dx : 0)),
		height: Math.max(1, height - top + (handle.includes('s') ? dy : 0)),
	};
}

function CanvasItems({ items, selected, select, drag, begin }: {
	items: Component[];
	selected?: string;
	select: (item: Component) => void;
	drag?: Drag;
	begin: (event: PointerEvent<HTMLDivElement>, item: Component) => void;
}) {
	return items.map(item => {
		const { element, children } = item;
		const rect = drag?.item === item ? drag.rect : item.rect;
		if (element.getAttribute('visible') === 'false') {
			return null;
		}
		const type = element.tagName;
		const supported = supportedTypes.has(type);
		const text = supported ? element.getAttribute('text') ?? element.getAttribute('value') : type + ' · ' + element.id;
		return (
			<div
				key={item.key}
				data-component={element.id}
				data-movable={movable(item)}
				onPointerDown={event => begin(event, item)}
				data-status={element.getAttribute('enable') === 'false' ? 'disabled' : 'enabled'}
				className={(supported ? type : 'placeholder') + ' ' + (element.getAttribute('cssclass') ?? '')}
				title={element.id}
				role="button"
				aria-label={element.id}
				aria-pressed={selected === item.key}
				tabIndex={0}
				style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
				onClick={event => {
					event.stopPropagation();
					select(item);
				}}
				onKeyDown={event => {
					if (event.key === 'Enter' || event.key === ' ') {
						event.preventDefault();
						event.stopPropagation();
						select(item);
					}
				}}
			>
				{type === 'Grid' ? <GridBody element={element} /> : text && <span>{text}</span>}
				{children.length > 0 && <CanvasItems items={children} selected={selected} select={select} drag={drag} begin={begin} />}
				{selected === item.key && movable(item) && ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(handle => (
					<i key={handle} data-handle={handle} style={{
						left: handle.includes('w') ? 0 : handle.includes('e') ? 'calc(100% - 8px)' : 'calc(50% - 4px)',
						top: handle.includes('n') ? 0 : handle.includes('s') ? 'calc(100% - 8px)' : 'calc(50% - 4px)',
						cursor: handle + '-resize',
					}} />
				))}
			</div>
		);
	});
}

export function DesignCanvas({ text, theme, source }: {
	text: string;
	theme?: string;
	source: RefObject<CodeEditorHandle | null>;
}) {
	const form = useMemo(() => parseForm(text), [text]);
	const [root, setRoot] = useState<ShadowRoot>();
	const [selected, setSelected] = useState<string>();
	const [drag, setDrag] = useState<Drag>();
	const [error, setError] = useState('');
	const [zoom, setZoom] = useState(100);

	const host = useCallback((target: HTMLDivElement | null) => {
		if (!target) {
			setRoot(undefined);
			return;
		}
		const outer = target.shadowRoot ?? target.attachShadow({ mode: 'open' });
		const surface = document.createElement('div');
		outer.replaceChildren(surface);
		setRoot(surface.attachShadow({ mode: 'open' }));
	}, []);

	useLayoutEffect(() => {
		if (root) {
			root.adoptedStyleSheets = [baseStyles, theme ?? '', canvasStyles].map(css => {
				const sheet = new CSSStyleSheet();
				sheet.replaceSync(css);
				return sheet;
			});
		}
	}, [root, theme]);

	useEffect(() => {
		function onKey(event: KeyboardEvent) {
			if (event.target instanceof HTMLInputElement) {
				return;
			}
			if (event.key === 'Escape') {
				setDrag(undefined);
			}
			if ((event.ctrlKey || event.metaKey) && /^[zy]$/i.test(event.key)) {
				event.preventDefault();
				event.stopPropagation();
				setDrag(undefined);
				source.current?.historyStep(event.shiftKey || event.key.toLowerCase() === 'y');
			}
		}
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, [source]);

	if (!form) {
		return <div className="fnx-loading">Source에서 Form의 XML과 크기를 확인해 주세요.</div>;
	}
	const active = selected ? findItem(form.items, selected) : undefined;
	const rect = drag && drag.item === active ? drag.rect : active?.rect;

	function commit(item: Component, values: Record<string, string>) {
		const indices: number[] = [];
		let node = item.element;
		while (node.parentElement) {
			indices.unshift([...node.parentElement.children].indexOf(node));
			node = node.parentElement;
		}
		const ok = source.current?.editAttributes(text, indices, item.element.tagName, values);
		setError(ok ? '' : '문서가 변경되었습니다. 최신 화면에서 다시 시도해 주세요.');
	}

	function begin(event: PointerEvent<HTMLDivElement>, item: Component) {
		event.stopPropagation();
		if (!event.isPrimary || event.button !== 0) {
			return;
		}
		setSelected(item.key);
		setError('');
		if (!movable(item)) {
			return;
		}
		const handle = (event.target as HTMLElement).dataset.handle ?? '';
		event.currentTarget.setPointerCapture(event.pointerId);
		setDrag({ item, handle, x: event.clientX, y: event.clientY, rect: item.rect });
	}

	function update(event: PointerEvent<HTMLDivElement>, finish: boolean) {
		if (!drag || !event.isPrimary) {
			return;
		}
		if (drag.item !== active) {
			setDrag(undefined);
			return;
		}
		const dx = Math.round((event.clientX - drag.x) * 100 / zoom);
		const dy = Math.round((event.clientY - drag.y) * 100 / zoom);
		const next = resize(drag, dx, dy);
		if (!finish) {
			setDrag({ ...drag, rect: next });
			return;
		}
		setDrag(undefined);
		const values = positionChanges(active.attrs, active.rect, next, active.parent, active.siblings);
		if (!values) {
			setError('참조한 컴포넌트의 위치와 크기를 확인해 주세요.');
		} else if (Object.keys(values).length) {
			commit(active, values);
		}
	}
	return (
		<div className="fnx-design">
			<div className="fnx-design-bar">
				<strong>{active?.element.id ?? form.id}</strong>
				{rect && <span>X {formatPixel(rect.x)}　Y {formatPixel(rect.y)}</span>}
				<span>{formatPixel(rect?.width ?? form.width)} × {formatPixel(rect?.height ?? form.height)}</span>
				<span className="fnx-design-mode">{theme ? 'Desktop 테마' : '기본 스타일'}</span>
				<select aria-label="배율" value={zoom} onChange={event => setZoom(Number(event.target.value))}>
					{[25, 50, 75, 100, 125, 150, 200].map(value => <option key={value} value={value}>{value}%</option>)}
				</select>
			</div>
			{form.warnings.size > 0 && <div className="fnx-banner fnx-banner-warn">{[...form.warnings].join(' ')}</div>}
			{error && <div className="fnx-banner fnx-banner-err">{error}</div>}
			<div className="fnx-design-body">
				<div className="fnx-design-scroll" onClick={() => setSelected(undefined)}>
					<div style={{
						width: form.bounds.right - form.bounds.left,
						height: form.bounds.bottom - form.bounds.top,
						zoom: zoom / 100,
					}}>
						<div ref={host} className="fnx-form-host" style={{
							position: 'relative', left: -form.bounds.left, top: -form.bounds.top,
							width: form.width, height: form.height,
						}} />
					</div>
					{root && createPortal(
						<div id="nexacontainer" className="Form" style={{ width: form.width, height: form.height }}
							onPointerMove={event => update(event, false)}
							onPointerUp={event => update(event, true)}
							onPointerCancel={() => setDrag(undefined)}
							onLostPointerCapture={() => setDrag(undefined)}
						>
							<CanvasItems items={form.items} selected={active?.key} select={item => setSelected(item.key)} drag={drag} begin={begin} />
						</div>, root,
					)}
				</div>
				{active && supportedTypes.has(active.element.tagName) && <Properties key={active.key} item={active} commit={commit} />}
			</div>
		</div>
	);
}

function formatPixel(value: number): number {
	return Number(value.toFixed(2));
}

function Properties({ item, commit }: {
	item: Component;
	commit: (item: Component, changes: Record<string, string>) => void;
}) {
	const type = item.element.tagName;
	const fields: string[] = coordinates.filter(key => item.attrs[key]);
	if (type === 'Button' || type === 'Static') {
		fields.push('text');
	} else if (type === 'Edit') {
		fields.push('value');
	}
	fields.push('cssclass', 'enable', 'taborder');
	return (
		<aside className="fnx-properties">
			<strong>Property</strong>
			<div className="fnx-property-type">{type} · {item.element.id}</div>
			{fields.map(name => {
				const value = item.element.getAttribute(name) ?? '';
				const coordinate = coordinates.some(key => key === name);
				return (
					<label key={name}>
						<span>{name}</span>
						{name === 'enable' ? (
							<select value={value || 'true'} onChange={event => commit(item, { enable: event.target.value })}>
								<option>true</option>
								<option>false</option>
							</select>
						) : (
							<input
								key={value}
								defaultValue={value}
								spellCheck={false}
								onKeyDown={event => {
									event.stopPropagation();
									if (event.key === 'Escape') {
										event.currentTarget.setCustomValidity('');
										event.currentTarget.value = value;
										event.currentTarget.blur();
									} else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
										event.currentTarget.blur();
									}
								}}
								onInput={event => event.currentTarget.setCustomValidity('')}
								onBlur={event => {
									const input = event.currentTarget;
									const next = input.value;
									if (value === next) {
										return;
									}
									if ((coordinate && !validPosition(next)) || (name === 'taborder' && !/^\d+$/.test(next))) {
										input.setCustomValidity('올바른 값을 입력해 주세요.');
										input.reportValidity();
										return;
									}
									commit(item, { [name]: next });
								}}
							/>
						)}
					</label>
				);
			})}
		</aside>
	);
}
