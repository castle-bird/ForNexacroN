import { create } from 'zustand';
import type { LinkTarget } from '../core/links';
import type { SdkMetaIndex } from '../core/metainfoTypes';
import type { XcssFile } from '../core/xcss';
import type { DocumentPayload, IncludedScriptInfo, ProjectSummary } from '../core/protocol';

type EditorTab = 'script' | 'source' | 'design' | LinkTarget;

interface EditorState {
	doc?: DocumentPayload;
	meta?: SdkMetaIndex;
	metaSource: 'loading' | 'cache' | 'parsed' | 'missing';
	project?: ProjectSummary;
	includes: IncludedScriptInfo[];
	styles: XcssFile[];
	/** Selected component keys. Kept here so the selection survives a tab change. */
	selected: string[];
	activeTab: EditorTab;
	apiPanelOpen: boolean;
	errorBanner?: string;
	setDocument: (doc: DocumentPayload) => void;
	setMeta: (meta: SdkMetaIndex | undefined, source: 'cache' | 'parsed' | 'missing') => void;
	setProject: (project: ProjectSummary | undefined) => void;
	setIncludes: (files: IncludedScriptInfo[]) => void;
	setStyles: (files: XcssFile[]) => void;
	setSelected: (keys: string[]) => void;
	setActiveTab: (tab: EditorTab) => void;
	toggleApiPanel: () => void;
	setErrorBanner: (message?: string) => void;
}

export const useEditorStore = create<EditorState>(set => ({
	doc: undefined,
	meta: undefined,
	metaSource: 'loading',
	project: undefined,
	includes: [],
	styles: [],
	selected: [],
	activeTab: 'source',
	apiPanelOpen: true,
	errorBanner: undefined,
	setDocument: doc => set(state => ({
		doc,
		// 최초 로드 시 Script 블록이 있으면 Script 탭, 아니면 Source 탭을 유지
		activeTab: state.doc ? state.activeTab : (doc.hasScriptBlock ? 'script' : 'source'),
	})),
	setMeta: (meta, source) => set({ meta, metaSource: source }),
	setProject: project => set({ project }),
	setIncludes: files => set({ includes: files }),
	setStyles: files => set({ styles: files }),
	setSelected: selected => set({ selected }),
	setActiveTab: activeTab => set({ activeTab }),
	toggleApiPanel: () => set(state => ({ apiPanelOpen: !state.apiPanelOpen })),
	setErrorBanner: errorBanner => set({ errorBanner }),
}));
