import { create } from 'zustand';
import type { SqlDialect } from '../core/codeOptions';
import type { TransactionWrapperConfig } from '../core/calls';
import { DEFAULT_LINK_TABS, linkTarget, type LinkKind, type LinkTab, type LinkToWebview, type TextSpan } from '../core/links';
import type { ToWebview } from '../core/protocol';
import { useEditorStore } from './store';

type MessageOf<T extends LinkToWebview['type']> = Extract<LinkToWebview, { type: T }>;
type ByKind<T> = Partial<Record<LinkKind, T>>;

interface LinkStore {
	sqlDialect: SqlDialect;
	transactionWrappers: TransactionWrapperConfig[];
	/** 모든 화면이 같이 쓰는 연결 탭 */
	tabs: readonly LinkTab[];
	links: ByKind<MessageOf<'linked'>>;
	files: ByKind<MessageOf<'linkFiles'>>;
	marks: ByKind<MessageOf<'mapperLinks'>>;
	/** 편집기가 열리면 보여 줄 자리 */
	reveal?: { kind: LinkKind; range: TextSpan };
	/** 공용 오류 배너는 Script·Source 편집이 반영될 때마다 지워지므로 따로 둔다 */
	notice?: string;
	/** 호스트가 알려 주기 전에 저장 안 함 표시를 켠다 */
	markDirty: (kind: LinkKind) => void;
}

export const useLinkStore = create<LinkStore>(set => ({
	sqlDialect: 'standard',
	transactionWrappers: [],
	tabs: DEFAULT_LINK_TABS,
	links: {},
	files: {},
	marks: {},
	markDirty: kind => set(state => {
		const link = state.links[kind];
		return link && !link.dirty ? { links: { ...state.links, [kind]: { ...link, dirty: true } } } : state;
	}),
}));

window.addEventListener('message', ({ data: msg }: MessageEvent<ToWebview | undefined>) => {
	const set = useLinkStore.setState;
	if (msg?.type === 'linkOptions') {
		set({ sqlDialect: msg.sqlDialect, transactionWrappers: msg.transactionWrappers });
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
	} else if (msg?.type === 'revealLink') {
		set({ reveal: { kind: msg.kind, range: msg.range }, notice: undefined });
		useEditorStore.getState().setActiveTab(linkTarget(msg.kind));
	} else if (msg?.type === 'linkNotice') {
		set({ notice: msg.message });
	}
});
