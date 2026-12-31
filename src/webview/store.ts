import { create } from 'zustand';
import type { GridBand } from '../core/gridModel';
import type { LinkTarget } from '../core/links';
import type { SdkMetaIndex } from '../core/metainfoTypes';
import type { XcssFile } from '../core/xcss';
import type { BuildStatus, DocumentPayload, IncludedScriptInfo, ProjectSummary, ToWebview } from '../core/protocol';
import { defaultViewSettings, type ViewSettings } from '../core/viewSettings';
import { post } from './host';

export type EditorTab = 'script' | 'source' | 'design' | 'api' | 'erd' | LinkTarget;
export type InspectorTab = 'Property' | 'Event' | 'Bind' | 'Style';

/** A Grid cell by its place. The document can change, so it never holds an element or its index. */
export interface GridCellRef {
	gridKey: string;
	formatId: string;
	band: GridBand;
	col: number;
	row: number;
}

interface EditorState {
	codeTheme: import('../core/codeTheme').CodeThemeState;
	codeThemeDraft?: Pick<import('../core/codeTheme').CodeThemeState, 'common' | 'own'>;
	doc?: DocumentPayload;
	/** Source text that the host has not confirmed yet. */
	draft?: { text: string; version?: number };
	meta?: SdkMetaIndex;
	metaSource: 'loading' | 'cache' | 'parsed' | 'missing';
	project?: ProjectSummary;
	includes: IncludedScriptInfo[];
	styles: XcssFile[];
	designImages: Record<string, string>;
	/** Theme CSS from the last QuickView build. */
	theme?: string;
	build: { status: BuildStatus; message?: string };
	locked: boolean;
	view: ViewSettings;
	/** Selected component keys. Kept here so the selection survives a tab change. */
	selected: string[];
	/** Selected cells of the selected Grid. The first one is the anchor of a range. */
	gridCells: GridCellRef[];
	/** Name of the Layout that the canvas shows. Empty for the default one. */
	activeLayout: string;
	/** Step of that Layout. */
	activeStep: number;
	/** Format shown on the canvas for each Grid. Without an entry it is the one that the runtime shows first. */
	gridFormats: Record<string, string>;
	activeTab: EditorTab;
	inspectorTab: InspectorTab;
	paletteOpen: boolean;
	apiPanelOpen: boolean;
	/** Script position to show once the editor has this text. */
	jump?: { script: string; cursor: number };
	errorBanner?: string;
	toast?: { message: string; error: boolean; key: number };
	setSelected: (keys: string[]) => void;
	setGridCells: (cells: GridCellRef[]) => void;
	setGridFormat: (gridKey: string, formatId: string) => void;
	setActiveLayout: (name: string) => void;
	setActiveStep: (step: number) => void;
	setActiveTab: (tab: EditorTab) => void;
	setErrorBanner: (message?: string) => void;
	setView: (values: Partial<ViewSettings>) => void;
}

export const useEditorStore = create<EditorState>(set => ({
	metaSource: 'loading',
	includes: [],
	styles: [],
	designImages: {},
	build: { status: 'idle' },
	locked: false,
	codeTheme: { theme: 'vscode' },
	view: defaultViewSettings,
	selected: [],
	gridCells: [],
	activeLayout: '',
	activeStep: 0,
	gridFormats: {},
	activeTab: 'source',
	inspectorTab: 'Property',
	paletteOpen: false,
	apiPanelOpen: true,
	// The cells belong to the Grid that is selected alone.
	setSelected: selected => set(({ gridCells }) => ({
		selected, gridCells: selected.length === 1 && selected[0] === gridCells[0]?.gridKey ? gridCells : [],
	})),
	setGridCells: gridCells => set({ gridCells }),
	setGridFormat: (gridKey, formatId) => set(({ gridCells, gridFormats }) => ({
		gridFormats: { ...gridFormats, [gridKey]: formatId },
		gridCells: gridCells.some(cell => cell.gridKey === gridKey && cell.formatId !== formatId) ? [] : gridCells,
	})),
	setActiveLayout: activeLayout => set({ activeLayout, activeStep: 0, gridCells: [] }),
	setActiveStep: activeStep => set({ activeStep, gridCells: [] }),
	setActiveTab: activeTab => set({ activeTab }),
	setErrorBanner: errorBanner => set({ errorBanner }),
	setView: values => {
		set(state => ({ view: { ...state.view, ...values } }));
		post({ type: 'setViewSettings', values });
	},
}));

let toastKey = 0;

export function notify(message: string, error = false) {
	useEditorStore.setState({ toast: message ? { message, error, key: ++toastKey } : undefined });
}

/** Shows why a command failed. */
export function notifyError(error: unknown, fallback: string) {
	notify(error instanceof Error ? error.message : fallback, true);
}

/** The newest Source text, including edits the host has not confirmed yet. */
export function currentText({ doc, draft }: EditorState) {
	return draft && (draft.version === undefined || draft.version > (doc?.version ?? 0)) ? draft.text : doc?.text;
}

/** A document keeps the ID of its Form while it is edited. */
const formId = (doc?: DocumentPayload) => /<Form\b[^>]*?\sid\s*=\s*(["'])(.*?)\1/.exec(doc?.text ?? '')?.[2];

function receive(message: ToWebview) {
	const set = useEditorStore.setState;
	switch (message.type) {
		case 'document':
			set(state => ({
				doc: message,
				activeTab: state.doc ? state.activeTab : message.isFdl ? 'design' : message.hasScriptBlock ? 'script' : 'source',
				...formId(state.doc) !== formId(message) && { activeLayout: '', activeStep: 0 },
			}));
			break;
		case 'codeAck':
			set(message.ok ? { errorBanner: undefined } : { errorBanner: message.error, jump: undefined });
			break;
		case 'metainfo':
			set({ meta: message.meta, metaSource: message.source });
			break;
		case 'projectInfo':
			set({ project: message.project });
			break;
		case 'includes':
			set({ includes: message.files });
			break;
		case 'buildStatus':
			set({ build: message });
			break;
		case 'designTheme':
			set({ theme: message.css });
			break;
		case 'styles':
			set({ styles: message.files });
			break;
		case 'designImages':
			set({ designImages: message.images });
			break;
		case 'fileLock':
			set({ locked: message.locked });
			break;
		case 'codeTheme':
			set({ codeTheme: message });
			break;
		case 'viewSettings':
			set({ view: message.values });
			break;
		case 'toast':
			notify(message.message, message.error);
			break;
	}
}

let started = false;
window.addEventListener('message', ({ data }: MessageEvent<ToWebview | undefined>) => {
	if (data?.type === 'viewSettings' && !started) {
		started = true;
		useEditorStore.setState({ apiPanelOpen: data.values.jsApiPanel });
	}
	if (data) {
		receive(data);
	}
});
