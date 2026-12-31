import { create } from 'zustand';
import { DEFAULT_CODE_OPTIONS, type CodeOptions } from '../core/codeOptions';
import { DEFAULT_LINK_TABS, linkTarget, type LinkKind, type LinkTab, type LinkToWebview, type TextSpan } from '../core/links';
import type { ToWebview } from '../core/protocol';
import type { TransactionWrapper } from '../core/wrappers';
import { notify, useEditorStore } from './store';

type MessageOf<T extends LinkToWebview['type']> = Extract<LinkToWebview, { type: T }>;
type ByKind<T> = Partial<Record<LinkKind, T>>;

interface LinkStore {
	options: CodeOptions;
	/** 프로젝트에서 찾은, transaction()을 대신 부르는 공통 함수 */
	transactionWrappers: TransactionWrapper[];
	/** 모든 화면이 같이 쓰는 연결 탭 */
	tabs: readonly LinkTab[];
	links: ByKind<MessageOf<'linked'>>;
	files: ByKind<MessageOf<'linkFiles'>>;
	marks: ByKind<MessageOf<'mapperLinks'>>;
	/** VS Code가 연결 파일에 낸 문제 */
	diagnostics: ByKind<MessageOf<'linkDiagnostics'>>;
	/** 편집기가 열리면 보여 줄 자리 */
	reveal?: { kind: LinkKind; range: TextSpan };
	/** 공용 오류 배너는 Script·Source 편집이 반영될 때마다 지워지므로 따로 둔다 */
	notice?: string;
	/** 호스트가 알려 주기 전에 저장 안 함 표시를 켠다 */
	markDirty: (kind: LinkKind) => void;
}

export const useLinkStore = create<LinkStore>(set => ({
	options: DEFAULT_CODE_OPTIONS,
	transactionWrappers: [],
	tabs: DEFAULT_LINK_TABS,
	links: {},
	files: {},
	marks: {},
	diagnostics: {},
	markDirty: kind => set(state => {
		const link = state.links[kind];
		return link && !link.dirty ? { links: { ...state.links, [kind]: { ...link, dirty: true } } } : state;
	}),
}));

window.addEventListener('message', ({ data: msg }: MessageEvent<ToWebview | undefined>) => {
	const set = useLinkStore.setState;
	if (msg?.type === 'linkOptions') {
		set({ options: { ...DEFAULT_CODE_OPTIONS, ...msg } });
	} else if (msg?.type === 'transactionWrappers') {
		set({ transactionWrappers: msg.wrappers });
	} else if (msg?.type === 'linkTabs') {
		set({ tabs: msg.tabs });
		const { activeTab, doc, setActiveTab } = useEditorStore.getState();
		if (msg.select) {
			setActiveTab(linkTarget(msg.select));
		} else if (activeTab.startsWith('link:') && !msg.tabs.some(tab => linkTarget(tab.id) === activeTab)) {
			setActiveTab(doc?.isFdl ? 'design' : 'source');
		}
	} else if (msg?.type === 'linked') {
		set(state => ({ links: { ...state.links, [msg.kind]: msg } }));
	} else if (msg?.type === 'linkFiles') {
		set(state => ({ files: { ...state.files, [msg.kind]: msg } }));
	} else if (msg?.type === 'mapperLinks') {
		set(state => ({ marks: { ...state.marks, [msg.kind]: msg } }));
	} else if (msg?.type === 'linkDiagnostics') {
		set(state => ({ diagnostics: { ...state.diagnostics, [msg.kind]: msg } }));
	} else if (msg?.type === 'revealLink') {
		set({ reveal: { kind: msg.kind, range: msg.range }, notice: undefined });
		useEditorStore.getState().setActiveTab(linkTarget(msg.kind));
	} else if (msg?.type === 'linkNotice') {
		if (msg.brief) {
			notify(msg.message);
		} else {
			set({ notice: msg.message });
		}
	}
});
