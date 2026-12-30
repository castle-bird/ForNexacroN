import { useEffect, useRef, useState, type JSX } from 'react';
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
import { GridContentsCanvas } from './gridContentsCanvas';
import { InlineInput } from './gridContentsCell';
import { GridContentsProps, type ContentsMeta } from './gridContentsProps';
import { GridContentsSource } from './gridContentsSource';
import { isAxis, type ContentsTarget } from './gridContentsTarget';
import { GridContentsToolbar } from './gridContentsToolbar';
import { contentsActions, ContentsMenu, type ContentsStep } from './gridMenu';
import { Menu, MenuItem, MenuSeparator } from './menu';
import { PopupActions, PopupTitle, usePopupWindow } from './popupWindow';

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
	/** `formatid` is only given when it was changed, and `binddataset` when a Grid without one got it. */
	onApply: (formatsXml: string, formatid?: string, binddataset?: string) => boolean;
	onClose: () => void;
}

/** The draft is a whole Grid, so that the planners of the document also work on it. */
interface History { past: string[]; present: string; future: string[] }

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
			formats: initialFormatsXml, formatid: defaultFormatId, binddataset,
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
	/** The button whose list of Datasets is open. */
	const [filling, setFilling] = useState<Element>();
	const [panel, setPanel] = useState(true);
	const [maximized, setMaximized] = useState(false);
	const [notice, setNotice] = useState('');
	const canvas = useRef<HTMLDivElement>(null);
	const { dialog, titleProps, resizeHandles, popupProps } = usePopupWindow({ maximized, onClose });

	const xml = history.present;
	const model = parseGridModel(xml, [])!;
	const format = resolveFormat(model, formatId);
	const shownFirst = resolveFormat(model)?.id;
	const dirty = xml !== opened.xml || (!!source && source.text !== source.base);
	/** Dataset of the Grid. The draft of a Grid without one can have it already. */
	const bound = binddataset || model.binddataset;
	const fillable = datasets.filter(({ columns }) => columns.length > 0);
	const focusCanvas = () => (canvas.current ?? dialog.current)?.focus({ preventScroll: true });

	// A control that goes away or is disabled drops the focus, and the next key would reach the canvas behind the window.
	useEffect(() => {
		if (!document.activeElement || document.activeElement === document.body) {
			(canvas.current ?? dialog.current)?.focus({ preventScroll: true });
		}
	}, [history, target, formatId, source, renaming, dialog]);

	/** What the numbers of the selected headers count on. */
	function headersOf(text: string) {
		const shown = resolveFormat(parseGridModel(text, [])!, format?.id);
		return (target?.kind === 'row' ? shown?.rows : shown?.columns)?.map(({ band }) => band).join();
	}

	function store(next: History) {
		if (isAxis(target) && headersOf(latest.current.present) !== headersOf(next.present)) {
			// The same number would be another row or column, and could be deleted by mistake.
			setTarget(undefined);
		}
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
		const next = parseGridModel(present, [])!;
		// A connection that the document has by now stays.
		const newBind = !binddataset && next.binddataset !== opened.binddataset ? next.binddataset : undefined;
		if (onApply(extractFormatsXml(present, [])!, next.formatid === defaultFormatId ? undefined : next.formatid, newBind)) {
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

	/** Makes Head and Body from a Dataset. Another format can show another one, so only a Grid without a Dataset is connected to it. */
	const fill = (dataset: DatasetSummary) => edit((text, id) => {
		const grid = new DOMParser().parseFromString(text, 'application/xml').documentElement;
		if (bound) {
			// The planner leaves the attribute alone when it already has the Dataset.
			grid.setAttribute('binddataset', dataset.id);
		}
		return planGridBind(text, grid, dataset, 'all', false, id);
	});
	const actions = contentsActions({ format, target, edit, select: setTarget });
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
				<PopupTitle titleProps={titleProps} badge="Grid" maximized={maximized} onMaximize={() => setMaximized(!maximized)} onClose={onClose}>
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
						<GridContentsToolbar actions={actions} history={{ undo: history.past.length > 0, redo: history.future.length > 0, step }}
							fill={{ problem: !format ? '편집할 Format이 없습니다.' : !fillable.length ? '컬럼이 있는 Dataset이 없습니다.' : undefined, open: !!filling, toggle: button => setFilling(filling ? undefined : button) }}
							panel={panel} setPanel={setPanel} done={focusCanvas} />
						<div className="gce-workspace">
							{format ? (
								<GridContentsCanvas key={format.id} handle={canvas} format={format} target={target} gridWidth={gridWidth} gridHeight={gridHeight} select={setTarget} openMenu={setMenu}
									resize={(axis, index, size) => {
										const row = format.rows[index];
										edit((text, id) => axis === 'column' ? planColumnResize(text, [], id, index, size) : planRowResize(text, [], id, row.band, row.bandRow, size));
									}}
									writeText={(cells, text) => edit(draft => cells.flatMap(({ path }) => planAttributes(draft, path, 'Cell', { text: text || undefined })))} />
							) : <div className="gce-canvas"><EmptyState icon="table" hint="위의 + 버튼으로 추가할 수 있습니다">Format이 없습니다</EmptyState></div>}
							{panel && <GridContentsProps {...{ format, target, metaObjects, enums, datasets, edit }} binddataset={bound} select={setTarget} />}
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
			{filling && (
				<Menu anchor={filling} onClose={() => {
					setFilling(undefined);
					focusCanvas();
				}}>
					{fillable.map(dataset => (
						<MenuItem key={dataset.id} label={dataset.id} detail={`${dataset.columns.length}컬럼${dataset.id === bound ? ' · 연결됨' : ''}`} action={() => fill(dataset)} />
					))}
				</Menu>
			)}
		</>
	);
}
