import { lazy, Suspense, useEffect, useMemo } from 'react';
import { linkTarget, type LinkTab, type LinkToExtension } from '../../core/links';
import { useLinkStore } from '../linkStore';
import { useEditorStore } from '../store';
import { EmptyState } from './emptyState';
import { LinkPicker } from './linkPicker';
import type { TabHint } from './tabs';

// Java·SQL·CSS 문법이 커서 연결된 탭을 처음 열 때 불러온다
const LinkedEditor = lazy(() => import('./linkedEditor'));

type Post = (msg: LinkToExtension) => void;

/** 탭 줄에 붙일 연결 상태: 연결 안 함은 흐리게, 저장 안 함은 점으로, VS Code가 낸 오류는 빨갛게 표시한다 */
export function useLinkHints(): Record<string, TabHint> {
	const tabs = useLinkStore(state => state.tabs);
	const links = useLinkStore(state => state.links);
	const diagnostics = useLinkStore(state => state.diagnostics);
	return useMemo(() => Object.fromEntries(tabs.map(({ id }) => {
		const link = links[id];
		const linked = link?.text !== undefined;
		const problems = diagnostics[id];
		const errors = linked && problems && problems.token === link.token ? problems.items.filter(item => item.severity === 'error').length : 0;
		const title = !link?.path ? '연결된 파일이 없습니다. 눌러서 연결할 수 있습니다.' : linked ? link.path : `파일을 찾지 못했습니다: ${link.path}`;
		return [linkTarget(id), { title: errors ? `${title} (오류 ${errors})` : title, unlinked: !linked, dirty: linked && link.dirty, error: errors > 0 }];
	})), [tabs, links, diagnostics]);
}

export function LinkNotice() {
	const notice = useLinkStore(state => state.notice);
	return notice && (
		<div className="fnx-banner fnx-banner-err" role="alert" data-testid="link-notice">
			<span>{notice}</span>
			<button type="button" className="icon codicon codicon-close" aria-label="닫기" title="닫기" onClick={() => useLinkStore.setState({ notice: undefined })} />
		</div>
	);
}

/** 연결 탭이 보이는 동안 화면(.xfdl)의 실행 취소를 막는다 */
export function useLinkKeys() {
	const active = useEditorStore(state => state.activeTab.startsWith('link:'));
	useEffect(() => {
		if (!active) {
			return;
		}
		// 편집기 밖(검색칸 등)의 Ctrl+Z가 VS Code로 넘어가 화면(.xfdl)을 되돌리지 않게 한다. 편집기 안은 편집기가 처리한 뒤 막는다
		const stop = (event: KeyboardEvent) => {
			// 팝업(Dataset 편집 등)은 자기 되돌리기가 있다
			if (event.target instanceof Element && event.target.closest('dialog')) {
				return;
			}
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
}

/** 탭 줄이 한 번 연 탭을 숨겨 두기만 해서 실행 취소 기록과 보내는 중인 편집을 지킨다 */
export function LinkPanel({ tab, active, post }: { tab: LinkTab; active: boolean; post: Post }) {
	const link = useLinkStore(state => state.links[tab.id]);
	return (
		<div className="link-panel" data-testid={`link-${tab.id}`}>
			{link?.path && link.text !== undefined && link.version !== undefined && link.token !== undefined ? (
				<Suspense fallback={<EmptyState kind="loading">편집기를 불러오고 있습니다…</EmptyState>}>
					<LinkedEditor key={link.token} kind={tab.id} token={link.token} path={link.path} text={link.text} version={link.version}
						dirty={Boolean(link.dirty)} active={active} post={post} />
				</Suspense>
			) : <LinkPicker tab={tab} active={active} missing={link?.path} token={link?.token} post={post} />}
		</div>
	);
}
