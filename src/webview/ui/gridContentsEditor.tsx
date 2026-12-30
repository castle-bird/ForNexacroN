import { useEffect, useRef, useState, type JSX } from 'react';
import { clsx } from 'clsx';
import { applyPlans, encodeAttribute, planAttributes } from '../../core/designEdit';
import {
	planAddEmptyFormat, planAddFormat, planDeleteFormat, planRenameFormat, planReplaceFormats, planSetFormatId,
} from '../../core/gridFormats';
import { planColumnResize, planRowResize } from '../../core/gridEdit';
import { extractFormatsXml, parseFormatsDraft, parseGridModel, resolveFormat, type GridModel } from '../../core/gridModel';
import type { MetaEnumValue } from '../../core/metainfoTypes';
import type { DatasetSummary } from '../../core/protocol';
import type { TextEditPlan } from '../../core/xfdl';
import { planXfdlFormat } from '../../core/xfdlFormat';
import { planGridBind } from '../design/gridBinding';
import { isModKey, isUndoRedo } from '../keys';
import { notifyError } from '../store';
import { EmptyState } from './emptyState';
import { GridContentsCanvas, InlineInput, type ContentsTarget } from './gridContentsCanvas';
import { GridContentsProps, type ContentsMeta } from './gridContentsProps';
import { GridContentsSource } from './gridContentsSource';
import { contentsActions, ContentsMenu, type ContentsAction, type ContentsStep } from './gridMenu';
import { Menu, MenuItem, MenuSeparator } from './menu';
import { PopupActions, PopupTitle, usePopupWindow } from './popupWindow';
import { ToolButton } from './toolButton';

export interface GridContentsEditorProps {
	gridId: string;
	gridWidth: number;
	gridHeight: number;
	/** `<Formats>` of the document. A Grid can have none. */
	initialFormatsXml?: string;
	/** Format that the canvas shows. */
	initialFormatId?: string;
	/** `formatid` of the Grid. */
	defaultFormatId: string;
	binddataset: string;
	datasets: readonly DatasetSummary[];
	enums?: Record<string, MetaEnumValue[]>;
	metaObjects: ContentsMeta;
	/** `formatid` is only given when it was changed. */
	onApply: (formatsXml: string, formatid?: string) => boolean;
	onClose: () => void;
}

/** The draft is a whole Grid, so that the planners of the document also work on it. */
interface History { past: string[]; present: string; future: string[] }

const icons = {
	insertLeft: 'M7.5 2.5h6v11h-6zM1 8h4M3 6v4', insertRight: 'M2.5 2.5h6v11h-6zM11 8h4M13 6v4', deleteColumn: 'M4.5 2.5h7v11h-7zM6.5 6.5l3 3M9.5 6.5l-3 3',
	insertAbove: 'M2.5 7.5h11v6h-11zM8 1v4M6 3h4', insertBelow: 'M2.5 2.5h11v6h-11zM8 11v4M6 13h4', deleteRow: 'M2.5 4.5h11v7h-11zM6.5 6.5l3 3M9.5 6.5l-3 3',
	merge: 'M1.5 3.5h13v9h-13zM3 8h3.5M5 6.5L6.5 8L5 9.5M13 8H9.5M11 6.5L9.5 8L11 9.5',
	unmerge: 'M1.5 3.5h13v9h-13zM8 3.5v9M6.5 8h-3M5 6.5L3.5 8L5 9.5M9.5 8h3M11 6.5L12.5 8L11 9.5',
};
type IconName = keyof typeof icons;

/** `<Formats>` of the draft, indented for reading. */
function sourceOf(xml: string) {
	const source = extractFormatsXml(xml, []) ?? '';
	return applyPlans(source, planXfdlFormat(source) ?? []);
}

function nextFormatId({ formats }: GridModel) {
	let n = 0;
	const id = () => 'format' + String(n).padStart(2, '0');
	while (formats.some(format => format.id === id())) {
		n++;
	}
	return formats.length ? id() : 'default';
}

export function GridContentsEditor({
	gridId, gridWidth, gridHeight, initialFormatsXml, initialFormatId, defaultFormatId, binddataset, datasets, enums, metaObjects, onApply, onClose,
}: GridContentsEditorProps): JSX.Element {
	/** The document as it was when the window opened. */
	const [opened] = useState(() => {
		const formats = initialFormatsXml ?? '<Formats>\n</Formats>';
		const check = parseFormatsDraft(formats);
		return {
			formats: initialFormatsXml, formatid: defaultFormatId,
			xml: `<Grid binddataset="${encodeAttribute(binddataset)}" formatid="${encodeAttribute(defaultFormatId)}">\n${formats}\n</Grid>`,
			// Formats that cannot be edited safely, such as two with one ID, have to be fixed in their source first.
			error: 'error' in check && /<Format[\s/>]/.test(formats) ? check.error : undefined,
		};
	});
	const [history, setHistory] = useState<History>({ past: [], present: opened.xml, future: [] });
	/** One event can save a value and then run a command. */
	const latest = useRef(history);
	const [formatId, setFormatId] = useState(initialFormatId ?? '');
	const [target, setTarget] = useState<ContentsTarget>();
	/** Set while the Design Source tab is open. */
	const [source, setSource] = useState(() => opened.error ? { base: sourceOf(opened.xml), text: sourceOf(opened.xml), error: opened.error as string | undefined } : undefined);
	const [renaming, setRenaming] = useState<string>();
	const [menu, setMenu] = useState<{ x: number; y: number; format?: string }>();
	const [panel, setPanel] = useState(true);
	const [notice, setNotice] = useState('');
	const canvas = useRef<HTMLDivElement>(null);
	const { dialog, titleProps, resizeHandles, popupProps } = usePopupWindow({ onClose });

	const xml = history.present;
	const model = parseGridModel(xml, [])!;
	const format = resolveFormat(model, formatId);
	const shownFirst = resolveFormat(model)?.id;
	const dirty = xml !== opened.xml || (!!source && source.text !== source.base);
	const dataset = datasets.find(({ id, columns }) => id === binddataset && columns.length > 0);
	const focusCanvas = () => (canvas.current ?? dialog.current)?.focus({ preventScroll: true });

	// A control that goes away or is disabled drops the focus, and the next key would reach the canvas behind the window.
	useEffect(() => {
		if (!document.activeElement || document.activeElement === document.body) {
			(canvas.current ?? dialog.current)?.focus({ preventScroll: true });
		}
	}, [history, target, formatId, source, renaming, dialog]);

	function store(next: History) {
		latest.current = next;
		setHistory(next);
		setNotice('');
	}

	function edit(...steps: ContentsStep[]) {
		try {
			const { past, present } = latest.current;
			const id = format?.id ?? '';
			const next = steps.reduce((text, step) => applyPlans(text, step(text, id)), present);
			if (next === present) {
				return;
			}
			store({ past: [...past, present], present: next, future: [] });
			return resolveFormat(parseGridModel(next, [])!, id);
		} catch (error) {
			notifyError(error, 'Grid를 수정할 수 없습니다.');
		}
	}

	function step(redo: boolean) {
		const { past, present, future } = latest.current;
		const next = (redo ? future : past).at(-1);
		if (next !== undefined) {
			store(redo ? { past: [...past, present], present: next, future: future.slice(0, -1) }
				: { past: past.slice(0, -1), present: next, future: [...future, present] });
		}
	}

	/** Takes over what was typed in Design Source. Tells whether it is valid. */
	function saveSource() {
		if (!source) {
			return true;
		}
		const checked = parseFormatsDraft(source.text);
		if ('error' in checked) {
			setSource({ ...source, error: checked.error });
			return false;
		}
		if (source.text !== source.base) {
			edit(text => planReplaceFormats(text, [], source.text));
			setSource({ base: source.text, text: source.text, error: undefined });
		}
		return true;
	}

	/** Goes to Contents first when Design Source is open. */
	function inContents(run?: () => void) {
		if (saveSource()) {
			setSource(undefined);
			run?.();
		}
	}

	function openSource() {
		if (!source) {
			const text = sourceOf(latest.current.present);
			setSource({ base: text, text, error: undefined });
		}
	}

	function confirm() {
		if (!saveSource()) {
			return;
		}
		const { present } = latest.current;
		if (present === opened.xml) {
			onClose();
			return;
		}
		if (!notice && (initialFormatsXml !== opened.formats || defaultFormatId !== opened.formatid)) {
			setNotice('창을 연 뒤 문서의 Grid가 변경되었습니다. 확인을 한 번 더 누르면 이 창의 내용으로 바꿉니다.');
			return;
		}
		const { formatid } = parseGridModel(present, [])!;
		if (onApply(extractFormatsXml(present, [])!, formatid === defaultFormatId ? undefined : formatid)) {
			onClose();
		}
	}

	function showFormat(id: string) {
		setFormatId(id);
		setTarget(undefined);
	}

	function addFormat(copy?: string) {
		inContents(() => {
			const id = nextFormatId(parseGridModel(latest.current.present, [])!);
			if (edit(text => copy === undefined ? planAddEmptyFormat(text, [], id) : planAddFormat(text, [], id, copy))) {
				showFormat(id);
			}
		});
	}

	const fill = () => dataset && edit((text, id) =>
		planGridBind(text, new DOMParser().parseFromString(text, 'application/xml').documentElement, dataset, 'all', false, id));
	const actions = contentsActions({ format, target, edit, select: setTarget });
	const iconButton = (icon: IconName, { label, problem, run }: ContentsAction) => (
		<button type="button" className="icon gce-tool" title={problem ? `${label} · ${problem}` : label} aria-label={label} disabled={!!problem}
			onClick={() => {
				run();
				focusCanvas();
			}}>
			<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={icons[icon]} /></svg>
		</button>
	);
	const stepButton = (label: string, redo: boolean) => (
		<button type="button" className={'icon gce-tool codicon codicon-' + (redo ? 'redo' : 'discard')} title={`${label} (Ctrl+${redo ? 'Y' : 'Z'})`} aria-label={label}
			disabled={!(redo ? history.future : history.past).length} onClick={() => {
				step(redo);
				focusCanvas();
			}} />
	);
	const gap = <span className="tools-gap" />;

	const tabMenu = (id: string) => (
		<>
			<MenuItem label="복사하여 추가" action={() => addFormat(id)} />
			<MenuItem label="이름 바꾸기" action={() => inContents(() => setRenaming(id))} />
			<MenuItem label="기본 Format으로 지정" disabled={(model.formatid || shownFirst) === id} action={() => inContents(() => edit(text => planSetFormatId(text, [], id)))} />
			<MenuSeparator />
			<MenuItem label="Format 삭제" disabled={model.formats.length <= 1} action={() => inContents(() => {
				if (edit(text => planDeleteFormat(text, [], id)) && id === format?.id) {
					showFormat('');
				}
			})} />
		</>
	);

	return (
		<>
			<dialog {...popupProps} className="popup grid-contents-editor" aria-label={`${gridId} Grid Contents Editor`}
				onKeyDown={event => {
					const typing = (event.target as Element).closest('input, .cm-editor');
					if (isUndoRedo(event.nativeEvent)) {
						event.stopPropagation();
						if (!typing) {
							event.preventDefault();
							step(isModKey(event.nativeEvent, 'y') || event.shiftKey);
						}
					} else if (event.key === 'Escape' && typing?.matches('.cm-editor')) {
						// Esc closes the lists and the search of the code editor, not the window.
						event.stopPropagation();
					} else {
						popupProps.onKeyDown(event);
					}
				}}>
				<PopupTitle titleProps={titleProps} badge="Grid" onClose={onClose}>
					<span className="grid-cells-id" title={gridId}>{gridId}</span><span className="popup-meta">· Grid Contents Editor{dirty && ' *'}</span>
				</PopupTitle>
				<div className="gce-formats" role="tablist" aria-label="Format">
					{model.formats.map(({ id }) => renaming === id ? (
						<InlineInput key={id} label="Format 이름" value={id} close={() => setRenaming(undefined)} commit={name => {
							const done = !!edit(text => planRenameFormat(text, [], id, name.trim()));
							if (done && id === format?.id) {
								setFormatId(name.trim());
							}
							return done;
						}} />
					) : (
						<button key={id} type="button" role="tab" className="gce-format" aria-selected={id === format?.id} title={id === shownFirst ? id + ' (기본 Format)' : id}
							onClick={() => inContents(() => id !== format?.id && showFormat(id))} onDoubleClick={() => inContents(() => setRenaming(id))}
							onContextMenu={event => {
								event.preventDefault();
								setMenu({ x: event.clientX, y: event.clientY, format: id });
							}}>
							{id}{id === shownFirst && <span className="codicon codicon-pinned" aria-hidden="true" />}
						</button>
					))}
					<button type="button" className="icon codicon codicon-add" title="Format 추가" aria-label="새 Format 추가" onClick={() => addFormat()} />
				</div>
				{notice && <p className="gce-error" role="alert">{notice}</p>}
				{source ? <GridContentsSource value={source.text} error={source.error} onChange={text => setSource({ ...source, text, error: undefined })} /> : (
					<>
						<div className="gce-tools" role="toolbar" aria-label="Grid 편집">
							{stepButton('실행 취소', false)}{stepButton('다시 실행', true)}{gap}
							{iconButton('insertLeft', actions.insertLeft)}{iconButton('insertRight', actions.insertRight)}{iconButton('deleteColumn', actions.deleteColumn)}
							{iconButton('insertAbove', actions.insertAbove)}{iconButton('insertBelow', actions.insertBelow)}{iconButton('deleteRow', actions.deleteRow)}{gap}
							{actions.bands.map(({ label, problem, run }) => <ToolButton key={label} icon="add" label={label} title={problem ?? label} disabled={!!problem} onClick={() => {
								run();
								focusCanvas();
							}} />)}{gap}
							{iconButton('merge', actions.merge)}{iconButton('unmerge', actions.unmerge)}
							{dataset && format && <>{gap}<ToolButton icon="database" label="Dataset으로 채우기" title={`${dataset.id}의 컬럼 ${dataset.columns.length}개로 Head와 Body를 다시 만듭니다.`}
								onClick={() => {
									fill();
									focusCanvas();
								}} /></>}
							<button type="button" className={clsx('icon codicon codicon-layout-sidebar-right gce-panel-toggle', { active: panel })} title={panel ? '속성 접기' : '속성 펼치기'}
								aria-label="속성 패널" aria-expanded={panel} onClick={() => setPanel(!panel)} />
						</div>
						<div className="gce-workspace">
							{format ? (
								<GridContentsCanvas key={format.id} handle={canvas} format={format} target={target} gridWidth={gridWidth} gridHeight={gridHeight} select={setTarget} openMenu={setMenu}
									resize={(axis, index, size) => {
										const row = format.rows[index];
										edit((text, id) => axis === 'column' ? planColumnResize(text, [], id, index, size) : planRowResize(text, [], id, row.band, row.bandRow, size));
									}}
									writeText={(cells, text) => edit(draft => cells.flatMap(({ path }) => planAttributes(draft, path, 'Cell', { text: text || undefined })))} />
							) : <div className="gce-canvas"><EmptyState icon="table" hint="위의 + 버튼으로 추가할 수 있습니다">Format이 없습니다</EmptyState></div>}
							{panel && <GridContentsProps {...{ format, target, metaObjects, enums, datasets, binddataset, edit }} select={setTarget} />}
						</div>
					</>
				)}
				<PopupActions onClose={onClose} onApply={confirm}>
					<div className="gce-modes" role="tablist" aria-label="보기">
						<button type="button" role="tab" aria-selected={!source} onClick={() => inContents()}>Contents</button>
						<button type="button" role="tab" aria-selected={!!source} onClick={openSource}>Design Source</button>
					</div>
				</PopupActions>
				{resizeHandles}
			</dialog>
			{/* Outside the window, so that Esc in a menu does not reach it. */}
			{menu && (menu.format === undefined
				? <ContentsMenu x={menu.x} y={menu.y} actions={actions} onClose={() => {
					setMenu(undefined);
					focusCanvas();
				}} />
				: <Menu key={menu.x + ',' + menu.y} x={menu.x} y={menu.y} onClose={() => {
					setMenu(undefined);
					focusCanvas();
				}}>{tabMenu(menu.format)}</Menu>)}
		</>
	);
}
