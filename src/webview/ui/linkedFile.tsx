import { lazy, Suspense, useEffect, useState } from 'react';
import { cleanPath, LINK_EXTS, LINK_TABS, linkTarget, type LinkTab, type LinkToExtension } from '../../core/links';
import type { LinkSuggestion } from '../../core/linkSuggest';
import { useLinkStore } from '../linkStore';
import { useEditorStore } from '../store';

// Java·SQL·CSS 문법이 커서 연결된 탭을 처음 열 때 불러온다
const LinkedEditor = lazy(() => import('./linkedEditor'));

type Post = (msg: LinkToExtension) => void;

export function LinkTabButtons() {
	const activeTab = useEditorStore(state => state.activeTab);
	const setActiveTab = useEditorStore(state => state.setActiveTab);
	const links = useLinkStore(state => state.links);
	return LINK_TABS.map(({ id, label }) => {
		const link = links[id];
		const linked = link?.text !== undefined;
		return (
			<button
				key={id}
				type="button"
				className={`fnx-tab ${activeTab === linkTarget(id) ? 'active' : ''} ${linked ? '' : 'fnx-tab-unlinked'}`}
				title={!link?.path ? '연결된 파일이 없습니다.' : linked ? link.path : `파일을 찾지 못했습니다: ${link.path}`}
				onClick={() => setActiveTab(linkTarget(id))}
			>
				{label}
				{linked && link.dirty && <span className="fnx-link-dot" role="img" aria-label="저장 안 됨"> ●</span>}
			</button>
		);
	});
}

export function LinkNotice() {
	const notice = useLinkStore(state => state.notice);
	return notice && (
		<div className="fnx-banner fnx-banner-err" role="alert" data-testid="link-notice">
			<span>{notice}</span>
			<button type="button" className="fnx-mini-btn" onClick={() => useLinkStore.setState({ notice: undefined })}>닫기</button>
		</div>
	);
}

export function LinkPanels({ post }: { post: Post }) {
	const activeTab = useEditorStore(state => state.activeTab);
	const active = activeTab.startsWith('link:');
	useEffect(() => {
		if (!active) {
			return;
		}
		// 편집기 밖(검색칸 등)의 Ctrl+Z가 VS Code로 넘어가 화면(.xfdl)을 되돌리지 않게 한다. 편집기 안은 편집기가 처리한 뒤 막는다
		const stop = (event: KeyboardEvent) => {
			const undo = (event.ctrlKey || event.metaKey) && !event.altKey && /^[zy]$/i.test(event.key);
			const inEditor = event.target instanceof Element && event.target.closest('.cm-editor') !== null;
			if (undo && inEditor === (event.currentTarget === document.body)) {
				event.stopPropagation();
			}
		};
		window.addEventListener('keydown', stop, true);
		document.body.addEventListener('keydown', stop);
		return () => {
			window.removeEventListener('keydown', stop, true);
			document.body.removeEventListener('keydown', stop);
		};
	}, [active]);
	return LINK_TABS.map(tab => <LinkPanel key={tab.id} tab={tab} active={activeTab === linkTarget(tab.id)} post={post} />);
}

/** 한 번 연 탭은 숨겨 두기만 해서 실행 취소 기록과 보내는 중인 편집을 지킨다 */
function LinkPanel({ tab, active, post }: { tab: LinkTab; active: boolean; post: Post }) {
	const link = useLinkStore(state => state.links[tab.id]);
	const [opened, setOpened] = useState(active);
	if (active && !opened) {
		setOpened(true);
	}
	if (!opened) {
		return null;
	}
	return (
		<div className="fnx-tab-panel" hidden={!active} data-testid={`link-${tab.id}`}>
			{link?.path && link.text !== undefined && link.version !== undefined && link.token !== undefined ? (
				<div className="fnx-editor-wrap fnx-link-editor">
					<Suspense fallback={<div className="fnx-loading">편집기를 불러오고 있습니다...</div>}>
						<LinkedEditor key={link.token} kind={tab.id} token={link.token} path={link.path} text={link.text} version={link.version}
							dirty={Boolean(link.dirty)} active={active} post={post} />
					</Suspense>
				</div>
			) : <LinkPicker tab={tab} active={active} missing={link?.path} token={link?.token} post={post} />}
		</div>
	);
}

function LinkPicker({ tab, active, missing, token, post }: { tab: LinkTab; active: boolean; missing?: string; token?: number; post: Post }) {
	const [query, setQuery] = useState('');
	const found = useLinkStore(state => state.files[tab.id]);
	useEffect(() => {
		if (active) {
			post({ type: 'findLinkFiles', kind: tab.id, query });
		}
	}, [active, post, query, tab.id]);
	const link = (path?: string) => {
		useLinkStore.setState({ notice: undefined });
		post({ type: 'link', kind: tab.id, path });
	};
	const results = query.trim() ? found?.files ?? [] : [];
	return (
		<form
			className="fnx-link-picker"
			onSubmit={event => {
				event.preventDefault();
				const typed = cleanPath(query);
				if (typed) {
					link(found?.query === query && found.files[0] ? found.files[0].file : typed);
				}
			}}
		>
			<h3>{tab.label} 파일 연결</h3>
			{missing && token !== undefined && (
				<p className="fnx-link-missing">
					연결한 파일을 찾지 못했습니다: {missing}
					<button type="button" className="fnx-mini-btn" onClick={() => post({ type: 'unlink', kind: tab.id, token })}>연결 해제</button>
				</p>
			)}
			<p>작업 영역과 for-nexacro-n.backendRoots 폴더의 {LINK_EXTS.join('·')} 파일을 연결할 수 있습니다.</p>
			<div className="fnx-link-search">
				<input value={query} onChange={event => setQuery(event.target.value)} spellCheck={false}
					aria-label={`${tab.label} 파일 검색`} placeholder="파일 이름이나 경로를 입력해 주세요" />
				<button type="button" className="fnx-tool-btn" onClick={() => link()}>찾아보기...</button>
			</div>
			{query.trim() ? (
				found?.query === query && !results.length
					? <p>검색 결과가 없습니다.</p>
					: <FileList label="검색 결과" items={results} onPick={link} />
			) : found?.suggestions.length ? (
				<>
					<h4>화면 이름으로 추천</h4>
					<FileList label="추천 파일" items={found.suggestions} onPick={link} />
				</>
			) : <p>{found ? '화면 이름과 맞는 추천 파일이 없습니다.' : '파일을 찾고 있습니다...'}</p>}
		</form>
	);
}

function FileList({ label, items, onPick }: { label: string; items: LinkSuggestion[]; onPick: (file: string) => void }) {
	return (
		<ul aria-label={label}>
			{items.map(item => (
				<li key={item.file}>
					<button type="button" className={item.fit ? 'fnx-link-fit' : undefined} title={item.file} onClick={() => onPick(item.file)}>
						<span>{item.name}</span>
						<small>{item.dir}</small>
						<em>{item.role}</em>
					</button>
				</li>
			))}
		</ul>
	);
}
