import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { layoutRects, type Rect } from '../../core/layout';
import { coordinates, elementRange, insertChildren, planAttributes, positionChanges, removeElement, validPosition } from '../../core/designEdit';
import type { TextEditPlan } from '../../core/xfdl';
import { planEventHandler } from '../../core/eventHandler';
import type { MetaObject } from '../../core/metainfoTypes';
import { useEditorStore } from '../store';
import { Outline } from './outline';
import { classNames } from '../../core/xcss';
import { BindPanel } from './bindPanel';
import { inlineStyle } from './componentStyle';
import { StylePanel } from './stylePanel';
import { columnMime, DatasetEditor, ObjectList } from './datasets';
import { datasetsOf, dropColumn, insertInto, newDataset } from './datasetTools';
import { handlerPrefix, renameComponent } from './renameComponent';
import { ComponentBody } from './componentBody';
import { useCanvasView, zoomLevels } from './canvasView';
import { distanceLines, type Bounds } from './distance';
import { PropertyPanel } from './propertyPanel';
import type { CodeEditorHandle } from '../editor/codeEditor';
import { allocator, baseLayout, copyItems, defaults, deletionBlock, indices, inspectable, newComponent, newPage, pasteItems, valueProperty, type Component } from './componentTools';

// Each editor webview has its own component clipboard, retained across tab changes.
let clipboard: { items: ReturnType<typeof copyItems>; parent: string; repeat: number } | undefined;

const tabHeight = 31;

function components(parent: Element, width: number, height: number, warnings: Set<string>, owner: { key: string; path: string }): Component[] {
	const layout = baseLayout(parent) ?? parent.querySelector(':scope > Layouts > Layout');
	if (!layout) {
		return [];
	}
	const nodes = [...layout.children].filter(node => node.hasAttribute('id'));
	const attributes = nodes.map(node => Object.fromEntries([...node.attributes].map(attr => [attr.name, attr.value])));
	const rects = layoutRects(attributes, width, height, warnings);
	const siblings = new Map(nodes.map((node, i) => [node.id, rects[i]]));
	return nodes.map((element, index) => {
		const rect = rects[index];
		const self = { key: owner.key + '/' + element.id, path: owner.path + element.id };
		const attrs = attributes[index];
		const nested = (node: Element, id: { key: string; path: string }, size: Rect) =>
			components(node, size.width, size.height, warnings, { key: id.key, path: id.path + '.form.' });
		let children: Component[] = [];
		if (element.tagName === 'Div' || element.tagName === 'PopupDiv') {
			children = nested(element, self, rect);
		} else if (element.tagName === 'Tab') {
			if (['left', 'right'].includes(attrs.tabposition)) {
				warnings.add(element.id + '의 탭 버튼은 캔버스에서 위쪽에 표시합니다.');
			}
			const strip = Number(attrs.tabbuttonheight) || tabHeight;
			const area = { x: 0, y: attrs.tabposition === 'bottom' ? 0 : strip, width: rect.width, height: Math.max(0, rect.height - strip) };
			children = [...element.querySelectorAll(':scope > Tabpages > Tabpage')].map(page => {
				const id = { key: self.key + '/' + page.id, path: self.path + '.' + page.id };
				return {
					...id, element: page, rect: area, children: nested(page, id, area), siblings: new Map(),
					parent: rect, attrs: Object.fromEntries([...page.attributes].map(attr => [attr.name, attr.value])),
				};
			});
		}
		return { ...self, element, rect, children, siblings, parent: { width, height }, attrs };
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
	const items = components(form, width, height, warnings, { key: form.id, path: '' });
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
	return { element: form, id: form.id, width, height, items, warnings, bounds };
}

const baseStyles = [
	':host { display:block; color-scheme:light; color:#25292f; font:13px "Malgun Gothic",sans-serif }',
	'.Form { position:relative; background:white }',
	'.Button { background:linear-gradient(#fff,#e8edf3); border:1px solid #acb5bf; border-radius:3px }',
	'.Edit,.Grid { background:white; border:1px solid #adb6c1 }',

	'.Edit,.Static,.MaskEdit,.TextArea,.Combo,.Calendar,.Spin,.MultiCombo,.TextField,.MultiLineTextField,.DateField,.SpinField,.SelectField { padding:0 4px }',
	'.MaskEdit,.TextArea,.Combo,.Calendar,.Spin,.MultiCombo,.ListBox,.CheckBoxSet,.FileUpload { background:white; border:1px solid #adb6c1 }',
	'.TextField,.MultiLineTextField,.DateField,.SpinField,.SelectField { background:white; border:1px solid #ccd2d9; border-radius:3px }',
	'.FileDownload { background:linear-gradient(#fff,#e8edf3); border:1px solid #acb5bf }',
	'.ProgressBar { background:#e6eaef }',
	'.Menu { background:#f3f5f8; border-bottom:1px solid #d0d6dd }',
	'.GroupBox::before { content:""; position:absolute; inset:8px 0 0; border:1px solid #c0c8d2 }',
	'.ImageViewer,.WebBrowser { background:#f6f8fa; border:1px dashed #b4bfcb; color:#66717e }',
	'.Tab { background:transparent }',
	'.TextArea > span { align-items:flex-start; white-space:pre-wrap }',
	'.Combo::after,.MultiCombo::after,.SelectField::after,.Calendar::after,.DateField::after,.Spin::after,.SpinField::after { content:"▾"; position:absolute; right:5px; top:50%; transform:translateY(-50%) }',
	'.Spin::after,.SpinField::after { content:"▴▾" }',
	'.CheckBox > span::before,.Radio > span::before { content:""; width:12px; height:12px; margin-right:5px; border:1px solid #8592a3; background:white }',
	'.Radio > span::before { border-radius:50% }',
	'.CheckBox[data-checked=true] > span::before { background:#0078d4; box-shadow:inset 0 0 0 2px white }',
	'.Div,.PopupDiv { outline:1px dashed #9ea8b4; outline-offset:-1px }',
	'.placeholder { background:#eef3f8; color:#556579; border:1px dashed #8094ab }',
].join('\n');

const canvasStyles = [
	'#nexacontainer { position:relative; box-sizing:border-box }',
	'#nexacontainer [data-component] { position:absolute; box-sizing:border-box; overflow:hidden; cursor:default; white-space:pre }',
	'#nexacontainer, #nexacontainer [data-container] { overflow:visible !important }',
	'[data-component]:hover { outline:1px solid #56a1ec; outline-offset:-1px }',
	'[data-component][aria-pressed=true] { outline:2px solid #0078d4; outline-offset:-2px }',
	'[data-component] > span { display:flex; align-items:center; height:100%; overflow:hidden }',
	'.Button > span,.FileDownload > span,.placeholder > span,.ImageViewer > span,.WebBrowser > span { justify-content:center }',
	'.GroupBox > span { position:absolute; left:10px; top:0; height:auto !important; padding:0 6px; background:white }',
	// A theme can paint the bar in any color.
	'.Menu > span { color:white; mix-blend-mode:difference; gap:20px; padding:0 8px !important }',
	'.ProgressBar > span { position:relative; z-index:0 }',
	'.ProgressBar b { position:absolute; left:0; top:0; height:100%; background:#5a9bd8; z-index:-1 }',
	'[data-component] > .items { flex-wrap:wrap; align-content:flex-start; gap:4px 14px; padding:4px }',
	'.items > i { font-style:normal }',
	'.ListBox > .items { display:block }',
	'.ListBox > .items > i { display:block; line-height:20px }',
	'.Radio > .items::before { display:none }',
	'.Radio > .items > i::before,.CheckBoxSet > .items > i::before { content:""; display:inline-block; width:12px; height:12px; margin-right:5px; border:1px solid #8592a3; background:white; vertical-align:-2px; box-sizing:border-box }',
	'.Radio > .items > i::before { border-radius:50% }',
	'.tabs { position:absolute; left:0; display:flex; width:100%; overflow:hidden }',
	'.tabs > button { height:100%; padding:0 11px; border:1px solid #c2c9d1; border-bottom:0; background:#eef1f5; color:#55606c; font:inherit; cursor:pointer }',
	'.tabs > button[aria-selected=true] { background:white; color:#25292f; font-weight:600 }',
	'.tabs > button[aria-current=true] { box-shadow:inset 0 0 0 2px #0078d4 }',
	'.page { position:absolute; left:0; width:100%; outline:1px solid #c2c9d1; outline-offset:-1px; background:white }',
	'.Grid table { width:100%; border-collapse:collapse; table-layout:fixed; font:inherit }',
	'.Grid td { border:1px solid #c8d0da; padding:0 5px; overflow:hidden; white-space:nowrap }',
	'.Grid tr:first-child { background:#edf1f6 }',
	'#nexacontainer [data-drop=true] { outline:2px dashed #16825d; outline-offset:-2px }',
	'#nexacontainer [data-movable=true] { cursor:move; user-select:none; touch-action:none }',
	'.distances { position:absolute; left:0; top:0; overflow:visible; pointer-events:none; z-index:3 }',
	'.distances line { stroke:#e5484d }',
	'.distances text { fill:#e5484d; stroke:white; paint-order:stroke; font-family:sans-serif }',
	'#nexacontainer [data-handle] { position:absolute; width:8px; height:8px; background:#0078d4; border:1px solid white; z-index:2; box-sizing:border-box }',
	'#nexacontainer[data-placing], #nexacontainer[data-placing] * { cursor:crosshair !important }',
].join('\n');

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

// Position in the Form, including the containers around the component.
function boundsOf(items: Component[], key: string, x = 0, y = 0): Bounds | undefined {
	const item = items.find(entry => key === entry.key || key.startsWith(entry.key + '/'));
	if (!item) {
		return undefined;
	}
	const left = x + item.rect.x;
	const top = y + item.rect.y;
	return key === item.key ? { left, top, right: left + item.rect.width, bottom: top + item.rect.height }
		: boundsOf(item.children, key, left, top);
}

function Distances({ form, from, to, zoom }: { form: NonNullable<ReturnType<typeof parseForm>>; from: Component[]; to: string; zoom: number }) {
	const boxes = from.map(item => boundsOf(form.items, item.key)!);
	const target = to ? boundsOf(form.items, to) : { left: 0, top: 0, right: form.width, bottom: form.height };
	if (!from.length || !target || from.some(item => item.key === to)) {
		return null;
	}
	const group = {
		left: Math.min(...boxes.map(box => box.left)), top: Math.min(...boxes.map(box => box.top)),
		right: Math.max(...boxes.map(box => box.right)), bottom: Math.max(...boxes.map(box => box.bottom)),
	};
	const size = 100 / zoom;
	return (
		<svg className="distances" width={form.width} height={form.height}>
			{distanceLines(group, target).map(({ x1, y1, x2, y2, horizontal, guide }, index) => {
				const length = Math.abs(horizontal ? x2 - x1 : y2 - y1);
				return length > 0 && (
					<g key={index} strokeWidth={size} fontSize={11 * size}>
						<line x1={x1} y1={y1} x2={x2} y2={y2} />
						{guide && <line {...guide} strokeDasharray={3 * size} />}
						<text x={(x1 + x2) / 2 + (horizontal ? 0 : 4 * size)} y={(y1 + y2) / 2 - (horizontal ? 4 * size : 0)}
							textAnchor={horizontal ? 'middle' : 'start'} strokeWidth={3 * size}>{formatPixel(length)}</text>
					</g>
				);
			})}
		</svg>
	);
}

function movable(item: Component) {
	const { attrs } = item;
	return defaults.has(item.element.tagName)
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

function CanvasItems({ items, ...shared }: {
	items: Component[];
	selected: string[];
	select: (item: Component) => void;
	drag?: Drag;
	begin: (event: PointerEvent<HTMLDivElement>, item: Component) => void;
	over?: string;
	pages: Record<string, string>;
	openPage: (tab: Component, page: Component) => void;
}) {
	const { selected, select, drag, begin, over, pages, openPage } = shared;
	return items.map(item => {
		const { element, children } = item;

		const chosen = selected.includes(item.key);
		let rect = item.rect;
		if (drag && chosen) {
			rect = drag.item === item ? drag.rect : resize({ ...drag, item },
				drag.rect.x - drag.item.rect.x, drag.rect.y - drag.item.rect.y);
		}
		if (element.getAttribute('visible') === 'false') {
			return null;
		}
		const type = element.tagName;
		const supported = defaults.has(type);
		const style = inlineStyle(item.attrs);
		return (
			<div
				key={item.key}
				data-component={element.id}
				data-path={item.key}
				data-container={type === 'Div' || type === 'PopupDiv' || undefined}
				data-checked={type === 'CheckBox' && ['true', '1'].includes(item.attrs.value)}
				data-movable={movable(item)}
				onPointerDown={event => begin(event, item)}
				data-status={element.getAttribute('enable') === 'false' ? 'disabled' : 'enabled'}
				className={[supported ? type : 'placeholder', ...classNames(item.attrs.cssclass)].join(' ')}
				title={element.id}
				role="button"
				aria-label={element.id}
				aria-pressed={chosen}
				data-drop={over === item.key}
				tabIndex={0}
				style={{ ...style.box, left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
				onClick={event => {
					event.stopPropagation();
					if (!event.detail) {
						select(item);
					}
				}}
				onKeyDown={event => {
					if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
						event.preventDefault();
						event.stopPropagation();
						select(item);
					}
				}}
			>
				{supported ? <ComponentBody element={element} style={style.text} /> : <span>{type + ' · ' + element.id}</span>}
				{type === 'Tab' ? <TabPages tab={item} page={activePage(item, selected, pages)} {...shared} />
					: children.length > 0 && <CanvasItems items={children} {...shared} />}
				{chosen && selected.length === 1 && movable(item) && ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(handle => (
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

// A selected page or component is always visible.
function activePage(tab: Component, selected: string[], pages: Record<string, string>) {
	const { children, key, attrs } = tab;
	return children.find(page => selected.some(other => other === page.key || other.startsWith(page.key + '/')))
		?? children.find(page => page.key === pages[key]) ?? children[Number(attrs.tabindex) || 0] ?? children[0];
}

function TabPages({ tab, page, ...shared }: { tab: Component; page?: Component } & Omit<Parameters<typeof CanvasItems>[0], 'items'>) {
	if (!page) {
		return null;
	}
	const { y, height } = page.rect;
	const strip = tab.rect.height - height;
	return (
		<>
			<div className="tabs" role="tablist" style={{ top: y ? 0 : height, height: strip }}>
				{tab.children.map(other => (
					<button key={other.key} type="button" role="tab" data-page={other.key} aria-selected={other === page}
						aria-current={shared.selected.includes(other.key)}
						onPointerDown={event => event.stopPropagation()}
						onClick={event => {
							event.stopPropagation();
							shared.openPage(tab, other);
						}}>{other.element.getAttribute('text') || other.element.id}</button>
				))}
			</div>
			<div className="page" data-path={page.key} data-container style={{ top: y, height }}>
				<CanvasItems items={page.children} {...shared} />
			</div>
		</>
	);
}

export function DesignCanvas({ text, theme, source, onScript, onInclude, onSource }: {
	text: string;
	theme?: string;
	source: RefObject<CodeEditorHandle | null>;
	onScript: (jump: { script: string; cursor: number }) => void;
	onInclude: (specifier: string, line?: number) => void;
	onSource: (xml: string, offset: number) => void;
}) {
	const meta = useEditorStore(state => state.meta);
	const includes = useEditorStore(state => state.includes);
	const styles = useEditorStore(state => state.styles);
	const [panel, setPanel] = useState<'Property' | 'Event' | 'Bind' | 'Style'>('Property');
	const [lower, setLower] = useState<'Outline' | 'Objects'>('Outline');
	const [editing, setEditing] = useState<number>();
	const [notice, setNotice] = useState('');
	const globals = useEditorStore(state => state.project?.globalDatasets);
	const registered = useEditorStore(state => state.project?.components);
	const xml = useMemo(() => text.replace(/\r\n/g, '\n'), [text]);
	const form = useMemo(() => parseForm(xml), [xml]);
	const [root, setRoot] = useState<ShadowRoot>();
	const stored = useEditorStore(state => state.selected);
	const setSelected = useEditorStore(state => state.setSelected);
	const [palette, setPalette] = useState(false);
	const [outline, setOutline] = useState(true);
	const [tool, setTool] = useState<string>();
	const placementHint = useRef<HTMLSpanElement>(null);
	const selection = form ? stored.map(key => findItem(form.items, key)).filter((item): item is Component => !!item) : [];
	// Undo or an outside change can remove a selected component.
	const selected = selection.map(item => item.key);
	const active = selection[0];
	const dataset = editing === undefined ? undefined : form?.element.querySelectorAll(':scope > Objects > Dataset')[editing];
	const [drag, setDrag] = useState<Drag>();
	const [over, setOver] = useState<string>();
	const [pages, setPages] = useState<Record<string, string>>({});
	const [error, setError] = useState('');
	const [measure, setMeasure] = useState<string>();
	const scroller = useRef<HTMLDivElement>(null);
	const { zoom, setZoom } = useCanvasView(scroller, !!form);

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


	function apply(edits: TextEditPlan[]) {
		const ok = source.current?.editDesign(xml, edits) ?? false;
		setNotice('');
		setError(ok ? '' : '문서가 변경되었습니다. 최신 화면에서 다시 시도해 주세요.');
		return ok;
	}

	function insert(parent: Element, path: string, entries: { id: string; xml: string }[]) {
		const layout = baseLayout(parent);
		if (!layout) {
			setError('기본 Layout이 있는 영역에만 추가할 수 있습니다.');
			return;
		}
		if (apply(insertChildren(xml, indices(layout), 'Layout', entries.map(entry => entry.xml)))) {
			setSelected(entries.map(entry => path + '/' + entry.id));
			setTool(undefined);
			return true;
		}
	}

	function followPointer(event: PointerEvent<HTMLDivElement>) {
		const hint = placementHint.current;
		if (!hint) {
			return;
		}
		hint.hidden = false;
		const { clientX, clientY } = event;
		const x = clientX + 16 + hint.offsetWidth > window.innerWidth ? clientX - hint.offsetWidth - 16 : clientX + 16;
		const y = clientY + 16 + hint.offsetHeight > window.innerHeight ? clientY - hint.offsetHeight - 16 : clientY + 16;
		hint.style.transform = `translate(${Math.max(0, x)}px, ${Math.max(0, y)}px)`;
	}

	function place(event: PointerEvent<HTMLDivElement>) {
		if (!tool || !form || event.button !== 0 || (event.target as HTMLElement).closest('[role="tab"]')) {
			return;
		}
		event.stopPropagation();
		const target = (event.target as HTMLElement).closest('[data-container]');
		const container = target ? findItem(form.items, target.getAttribute('data-path') ?? '') : undefined;
		const parent = container?.element ?? form.element;
		const box = (target ?? event.currentTarget).getBoundingClientRect();
		const x = Math.round((event.clientX - box.left) * 100 / zoom);
		const y = Math.round((event.clientY - box.top) * 100 / zoom);
		const [width, height] = defaults.get(tool)!;
		const layout = baseLayout(parent);
		if (!layout && container && !parent.hasAttribute('url') && !parent.children.length) {
			const range = elementRange(xml, indices(parent), parent.tagName);
			if (range && xml.slice(range.end - 2, range.end) === '/>') {
				const id = tool + '00';
				const child = newComponent(tool, id, '0', { x, y, width, height });
				const content = '><Layouts><Layout>' + child + '</Layout></Layouts></' + parent.tagName + '>';
				if (apply([{ start: range.end - 2, end: range.end, text: content }])) {
					setSelected([container.key + '/' + id]);
					setTool(undefined);
				}
				return;
			}
		}
		if (!layout) {
			setError('기본 Layout이 있는 영역에만 추가할 수 있습니다.');
			return;
		}
		const { id, taborder } = allocator(layout)(tool);
		insert(parent, container?.key ?? form.id, [{ id, xml: newComponent(tool, id, taborder, { x, y, width, height }) }]);
	}

	// Deleting a page moves the later ones, so tabindex has to keep pointing at the same page.
	function keepOpenPage(): TextEditPlan[] {
		const page = active?.element.tagName === 'Tabpage' ? active.element : undefined;
		const tab = page?.parentElement?.parentElement;
		const open = Number(tab?.getAttribute('tabindex'));
		if (!page || !tab || !open) {
			return [];
		}
		const pages = [...page.parentElement!.children];
		const index = pages.indexOf(page);
		return index < open || open >= pages.length - 1
			? planAttributes(xml, indices(tab), 'Tab', { tabindex: String(Math.max(0, open - 1)) }) : [];
	}

	function action(key: string) {
		if (!form) {
			return;
		}
		setError('');
		setDrag(undefined);
		setTool(undefined);
		if (key === 'a') {
			setSelected(form.items.filter(item => defaults.has(item.element.tagName) && item.attrs.visible !== 'false').map(item => item.key));
			return;
		}
		if (key === 'v' && clipboard) {
			const parent = clipboard.parent === form.id ? form.element : findItem(form.items, clipboard.parent)?.element;
			const layout = parent && baseLayout(parent);
			if (!parent || !layout) {
				setError('복사한 요소의 원래 Layout을 찾을 수 없습니다.');
				return;
			}
			try {
				if (insert(parent, clipboard.parent, pasteItems(layout, clipboard.items, clipboard.repeat))) {
					clipboard.repeat++;
				}
			} catch (error) {
				setError(String(error));
			}
			return;
		}
		if (!active || !selection.every(item => (key === 'delete' ? inspectable : defaults.has.bind(defaults))(item.element.tagName))) {
			return;
		}
		if (key === 'c') {
			try {
				const ordered = [...selection].sort((a, b) =>
					a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
				clipboard = { items: copyItems(xml, ordered), parent: active.key.slice(0, active.key.lastIndexOf('/')), repeat: 0 };
			} catch (error) {
				setError(String(error));
			}
		} else if (key === 'delete') {
			const reason = deletionBlock(selection);
			if (reason) {
				setError(reason);
				return;
			}
			const edits = selection.map(item => removeElement(xml, indices(item.element), item.element.tagName));
			if (edits.every(edit => edit !== undefined) && apply([...edits, ...keepOpenPage()])) {
				setSelected([]);
			}
		}
	}

	const onKey = useEffectEvent((event: KeyboardEvent) => {
		if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.altKey) {
			return;
		}
		const key = event.key.toLowerCase();
		if (key === 'escape') {
			setDrag(undefined);
			setTool(undefined);
			setError('');
			return;
		}
		if (key === 'f12' && form && !dataset) {
			event.preventDefault();
			event.stopPropagation();
			const target = active?.element ?? form.element;
			onSource(xml, elementRange(xml, indices(target), target.tagName)?.start ?? 0);
			return;
		}
		if (key !== 'delete' && !((event.ctrlKey || event.metaKey) && /^[zyacv]$/.test(key))) {
			return;
		}
		// Component shortcuts must not reach the canvas behind the Dataset editor or list.
		if (key !== 'z' && key !== 'y' && (dataset || (event.target instanceof Element && event.target.closest('.fnx-objects')))) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		if (key === 'z' || key === 'y') {
			setDrag(undefined);
			source.current?.historyStep(event.shiftKey || key === 'y');
		} else if (!event.repeat) {
			action(key);
		}
	});

	useEffect(() => {
		const listener = (event: KeyboardEvent) => onKey(event);
		const released = (event: Event) => {
			if (!(event instanceof KeyboardEvent) || event.key === 'Alt') {
				setMeasure(undefined);
			}
		};
		window.addEventListener('keydown', listener, true);
		window.addEventListener('keyup', released);
		window.addEventListener('blur', released);
		return () => {
			window.removeEventListener('keydown', listener, true);
			window.removeEventListener('keyup', released);
			window.removeEventListener('blur', released);
		};
	}, []);

	const revealSelected = useEffectEvent(() => {
		if (selected.length) {
			root?.querySelector('[data-path="' + CSS.escape(selected[0]) + '"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		}
	});
	useEffect(() => {
		const frame = requestAnimationFrame(() => revealSelected());
		return () => cancelAnimationFrame(frame);
	}, [root]);

	if (!form) {
		return <div className="fnx-loading">Source에서 Form의 XML과 크기를 확인해 주세요.</div>;
	}

	const rect = drag && drag.item === active ? drag.rect : active?.rect;

	function commit(item: Component, values: Record<string, string | undefined>) {
		apply(planAttributes(xml, indices(item.element), item.element.tagName, values));
	}

	function renameActive(to: string) {
		if (!form || !active) {
			return;
		}
		try {
			const { edits, notice } = renameComponent(xml, form.element, active, to);
			if (apply(edits)) {
				const next = active.key.slice(0, active.key.lastIndexOf('/') + 1) + to;
				const move = (key: string) => key === active.key || key.startsWith(active.key + '/') ? next + key.slice(active.key.length) : key;
				setPages(Object.fromEntries(Object.entries(pages).map(([tab, page]) => [move(tab), move(page)])));
				setSelected([next]);
				setNotice(notice);
			}
		} catch (error) {
			setError(error instanceof Error ? error.message : 'ID를 바꿀 수 없습니다.');
		}
	}

	function addPage(tab: Component) {
		const used = new Set(tab.children.map(page => page.element.id));
		let n = 1;
		while (used.has('Tabpage' + n)) {
			n++;
		}
		const id = 'Tabpage' + n;
		if (apply(insertInto(xml, tab.element, 'Tabpages', [newPage(id)]))) {
			setSelected([tab.key + '/' + id]);
		}
	}

	function openPage(tab: Component, page: Component) {
		setPages({ ...pages, [tab.key]: page.key });
		setTool(undefined);
		setError('');
		setSelected([page.key]);
	}

	function objectFor(element: Element) {
		return meta?.objects[meta.byShortName[element.tagName] ?? 'nexacro.' + element.tagName];
	}

	function openEvent({ element, path }: Component, name: string) {
		const bound = element.getAttribute(name)?.trim();
		const handler = bound || handlerPrefix(path) + name;
		const event = objectFor(element)?.events.find(entry => entry.name === name);
		try {
			const result = planEventHandler(xml, {
				indices: indices(element), tag: element.tagName, name, handler, bound: Boolean(bound),
				eventType: event?.eventInfoType || (name === 'onclick' ? 'nexacro.ClickEventInfo' : undefined),
			});
			if (bound && result.edits.length) {
				for (const file of includes) {
					const symbol = file.symbols.find(entry => entry.name === handler);
					if (symbol) {
						onInclude(file.specifier, symbol.line);
						return;
					}
				}
			}
			if (!result.edits.length || apply(result.edits)) {
				onScript({ script: result.script, cursor: result.cursor });
			}
		} catch (error) {
			setError(error instanceof Error ? error.message : '이벤트 함수를 열 수 없습니다.');
		}
	}

	function defaultEvent(target: HTMLElement) {
		const node = target.closest<HTMLElement>('[data-component]');
		const item = node && form && findItem(form.items, node.dataset.path);
		if (!item || !defaults.has(item.element.tagName) || target.closest('[data-handle], [role="tab"]')) {
			return;
		}
		const obj = objectFor(item.element);
		const name = obj?.dblclickEvent || (item.element.tagName === 'Button' ? 'onclick' : undefined);
		if (name) {
			openEvent(item, name);
		} else {
			setPanel('Event');
		}
	}

	function selectFromTree(item?: Component) {
		setTool(undefined);
		setDrag(undefined);
		setError('');
		setSelected(item ? [item.key] : []);
		// Keep the page open after the selection moves away.
		const keys = item?.key.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/')) ?? [];
		setPages({ ...pages, ...Object.fromEntries(keys.slice(1).map((key, index) => [keys[index], key])) });
		const selector = item ? '[data-path="' + CSS.escape(item.key) + '"]' : '#nexacontainer';
		requestAnimationFrame(() => {
			root?.querySelector(selector)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		});
	}

	function dropTarget(event: DragEvent<HTMLDivElement>) {
		if (!form || !event.dataTransfer.types.includes(columnMime)) {
			return;
		}
		const node = (event.target as HTMLElement).closest<HTMLElement>('[data-path]');
		const item = node ? findItem(form.items, node.dataset.path) : undefined;
		return item && valueProperty(item.element.tagName) ? item : undefined;
	}

	function drop(event: DragEvent<HTMLDivElement>) {
		setOver(undefined);
		const item = dropTarget(event);
		if (!item || !form) {
			return;
		}
		event.preventDefault();
		const [id, column] = JSON.parse(event.dataTransfer.getData(columnMime)) as [string, string];
		// The document can change while the column is being dragged.
		if (!datasetsOf(form.element, globals).some(entry => entry.id === id && entry.columns.includes(column))) {
			setError(id + '.' + column + ' 컬럼을 찾을 수 없습니다.');
			return;
		}
		const plan = dropColumn(xml, form.element, item, id, column);
		if (!plan || (plan.edits.length > 0 && !apply(plan.edits))) {
			return;
		}
		setNotice(plan.notice);
		setTool(undefined);
		setSelected([item.key]);
		setPanel('Bind');
	}

	// The panel closes on pointerdown, before the browser would blur its input and save the value.
	function saveInput() {
		if (document.activeElement instanceof HTMLInputElement) {
			document.activeElement.blur();
		}
	}

	function begin(event: PointerEvent<HTMLDivElement>, item: Component) {
		event.stopPropagation();
		saveInput();
		if (!event.isPrimary || event.button !== 0) {
			return;
		}
		if ((event.ctrlKey || event.metaKey || event.shiftKey) && active?.element.parentElement === item.element.parentElement) {
			setSelected(selected.includes(item.key) ? selected.filter(key => key !== item.key) : [...selected, item.key]);
			return;
		}
		const group = selected.includes(item.key) ? selection : [item];
		setSelected([item.key, ...group.filter(other => other !== item).map(other => other.key)]);
		setError('');
		if (!group.every(movable)) {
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
		const moving = selection.length > 1 ? new Set(selection.map(item => item.element.id)) : undefined;
		const edits: TextEditPlan[] = [];
		for (const item of selection) {
			const target = item === active ? next : resize({ ...drag, item }, dx, dy);
			const values = positionChanges(item.attrs, item.rect, target, item.parent, item.siblings, moving);
			if (!values) {
				setError('참조한 컴포넌트의 위치와 크기를 확인해 주세요.');
				return;
			}
			if (Object.keys(values).length) {
				edits.push(...planAttributes(xml, indices(item.element), item.element.tagName, values));
			}
		}
		if (edits.length) {
			apply(edits);
		}
	}
	return (
		<div className="fnx-design">
			<div className="fnx-design-bar">
				<button className="fnx-tool-btn" aria-pressed={palette} onClick={() => {
					setPalette(!palette);
					setTool(undefined);
				}}>Palette</button>
				<strong>{selection.length > 1 ? selection.length + '개 선택' : active?.element.id ?? form.id}</strong>
				{tool && <span role="status">{tool} · 원하는 위치를 클릭해 추가 · Esc 취소</span>}
				{rect && <span>X {formatPixel(rect.x)}　Y {formatPixel(rect.y)}</span>}
				<span>{formatPixel(rect?.width ?? form.width)} × {formatPixel(rect?.height ?? form.height)}</span>
				<span className="fnx-design-mode">{theme ? 'Desktop 테마' : '기본 스타일'}</span>
				<button className="fnx-tool-btn" aria-pressed={outline} onClick={() => setOutline(!outline)}>Outline</button>
				<select aria-label="배율" value={zoom} onChange={event => setZoom(Number(event.target.value))}>
					{zoomLevels.map(value => <option key={value} value={value}>{value}%</option>)}
				</select>
			</div>
			{form.warnings.size > 0 && <div className="fnx-banner fnx-banner-warn">{[...form.warnings].join(' ')}</div>}
			{error && <div className="fnx-banner fnx-banner-err">{error}</div>}
			{notice && <div className="fnx-banner fnx-banner-warn">{notice}</div>}
			{dataset && (
				<DatasetEditor key={editing} xml={xml} form={form.element} dataset={dataset} message={error || notice}
					apply={apply} fail={setError} notify={setNotice} close={() => {
						setEditing(undefined);
						setError('');
					}} />
			)}
			<div className="fnx-design-body">
				{tool && (
					<span ref={placementHint} className="fnx-placement-hint" hidden aria-hidden="true">
						<b>+</b> {tool} 추가
					</span>
				)}
				{palette && (
					<aside className="fnx-palette">
						{[...defaults.keys()].filter(type => !registered?.length || registered.includes(type)).map(type => (
							<button key={type} aria-pressed={tool === type} onClick={() => {
								setTool(tool === type ? undefined : type);
								setError('');
							}}>{type}</button>
						))}
					</aside>
				)}
				<div className="fnx-design-scroll" ref={scroller} onPointerDown={() => {
					saveInput();
					setSelected([]);
				}}>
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
							data-placing={tool}
							onDoubleClick={event => defaultEvent(event.target as HTMLElement)}
							onPointerDownCapture={place}
							onPointerEnter={followPointer}
							onPointerLeave={() => {
								setMeasure(undefined);
								if (placementHint.current) {
									placementHint.current.hidden = true;
								}
							}}
							onPointerMove={event => {
								if (tool) {
									followPointer(event);
									return;
								}
								const over = (event.target as HTMLElement).closest('[data-component]')?.getAttribute('data-path');
								setMeasure(event.altKey && !drag && active ? over ?? '' : undefined);
								update(event, false);
							}}
							onPointerUp={event => update(event, true)}
							onPointerCancel={() => setDrag(undefined)}
							onLostPointerCapture={() => setDrag(undefined)}
							onDragOver={event => {
								const item = dropTarget(event);
								setOver(item?.key);
								if (item) {
									event.preventDefault();
									event.dataTransfer.dropEffect = 'link';
								}
							}}
							onDragLeave={event => {
								if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
									setOver(undefined);
								}
							}}
							onDrop={drop}
						>
							<CanvasItems items={form.items} selected={selected} select={item => setSelected([item.key])} drag={drag} begin={begin} over={over}
								pages={pages} openPage={openPage} />
							{measure !== undefined && <Distances form={form} from={selection} to={measure} zoom={zoom} />}
						</div>, root,
					)}
				</div>
				{(outline || (selection.length === 1 && active && inspectable(active.element.tagName))) && (
					<aside className="fnx-inspector">
						{selection.length === 1 && active && inspectable(active.element.tagName) && (
							<div className="fnx-inspector-top">
								<div className="fnx-inspector-tabs">
									{(['Property', 'Event', 'Bind', 'Style'] as const).map(tab => (
										<button key={tab} className="fnx-tab" aria-pressed={panel === tab} onClick={() => setPanel(tab)}>{tab}</button>
									))}
								</div>
								{panel === 'Property' && (
									<PropertyPanel key={active.key} item={active} object={objectFor(active.element)} enums={meta?.enums}
										change={values => commit(active, values)} rename={renameActive} addPage={() => addPage(active)} open={onInclude} />
								)}
								{panel === 'Bind' && (
									<BindPanel key={active.key} xml={xml} form={form.element} item={active}
										datasets={datasetsOf(form.element, globals)} apply={apply} />
								)}
								{panel === 'Style' && (
									<StylePanel key={active.key} item={active} object={objectFor(active.element)} enums={meta?.enums}
										files={styles} change={values => commit(active, values)} open={onInclude} />
								)}
								{panel === 'Event' && (
									<Events key={active.key} element={active.element} object={objectFor(active.element)}
										open={name => openEvent(active, name)} />
								)}
							</div>
						)}
						{outline && (
							<section className="fnx-outline">
								<div className="fnx-inspector-tabs">
									{(['Outline', 'Objects'] as const).map(tab => (
										<button key={tab} className="fnx-tab" aria-pressed={lower === tab} onClick={() => setLower(tab)}>{tab}</button>
									))}
								</div>
								{lower === 'Outline'
									? <Outline form={form.element} items={form.items} selected={selected} select={selectFromTree} />
									: <ObjectList form={form.element} globals={globals ?? []} open={setEditing} add={() => {
										if (apply(newDataset(xml, form.element))) {
											setEditing(form.element.querySelectorAll(':scope > Objects > Dataset').length);
										}
									}} />}
							</section>
						)}
					</aside>
				)}
			</div>
		</div>
	);
}

function formatPixel(value: number): number {
	return Number(value.toFixed(2));
}

function Events({ element, object, open }: { element: Element; object?: MetaObject; open: (name: string) => void }) {
	const [filter, setFilter] = useState('');
	const events = new Map(object?.events.map(event => [event.name, event.description]));
	const names = new Set([...events.keys(), ...element.getAttributeNames().filter(name => /^(?:on|can)\w+$/.test(name))]);
	if (object?.dblclickEvent) {
		names.add(object.dblclickEvent);
	}
	if (!names.size) {
		names.add('onclick');
	}
	const visible = [...names].filter(name =>
		(name + ' ' + (element.getAttribute(name) ?? '')).toLowerCase().includes(filter.toLowerCase()))
		.sort((a, b) => Number(element.hasAttribute(b)) - Number(element.hasAttribute(a)) || a.localeCompare(b));
	return (
		<div className="fnx-events">
			<div className="fnx-property-type">{element.tagName} · {element.id}</div>
			<input className="fnx-api-search" aria-label="이벤트 검색" placeholder="이벤트 또는 함수 검색"
				value={filter} onChange={event => setFilter(event.target.value)} />
			{visible.map(name => (
				<button key={name} title={events.get(name)} onClick={() => open(name)}>
					<span>{name}</span>
					<span>{element.getAttribute(name) || '+ 생성'}</span>
				</button>
			))}
			{!visible.length && <div className="fnx-api-empty">검색 결과가 없습니다.</div>}
		</div>
	);
}
