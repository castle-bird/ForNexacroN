// From ForWebsquare5 2d25d28 (src/webview/ui/linkedFile.tsx). The host searches the files.
import { useEffect, useState, type KeyboardEvent } from 'react';
import { clsx } from 'clsx';
import { cleanPath, LINK_EXTS, type LinkTab, type LinkToExtension } from '../../core/links';
import type { LinkSuggestion } from '../../core/linkSuggest';
import { useLinkStore } from '../linkStore';
import { EmptyState } from './emptyState';

/** ↑↓ walks through the search field and the files below it. */
function moveFocus(event: KeyboardEvent<HTMLFormElement>) {
	if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
		return;
	}
	const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('input, .link-suggest-item')];
	const next = stops[stops.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1)];
	if (next) {
		event.preventDefault();
		next.focus();
	}
}

/** What a linked tab shows until it has a file. `missing` is a linked file that no longer exists. */
export function LinkPicker({ tab, active, missing, token, post }: {
	tab: LinkTab; active: boolean; missing?: string; token?: number; post: (msg: LinkToExtension) => void;
}) {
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
	const typed = cleanPath(query);
	const current = found?.query === query;
	return (
		<div className="link-picker">
			<form onKeyDown={moveFocus} onSubmit={event => {
				event.preventDefault();
				if (typed) {
					link(current && found.files[0] ? found.files[0].file : typed);
				}
			}}>
				<h3>{tab.label} 파일 연결</h3>
				{missing && token !== undefined && (
					<p className="link-missing">
						<span className="codicon codicon-warning" aria-hidden="true" />
						<span>연결한 파일을 찾지 못했습니다: {missing}</span>
						<button type="button" className="btn btn-secondary" onClick={() => post({ type: 'unlink', kind: tab.id, token })}>연결 해제</button>
					</p>
				)}
				<p className="link-picker-hint">작업 영역과 for-nexacro-n.backendRoots 폴더의 {LINK_EXTS.join('·')} 파일을 연결할 수 있습니다.</p>
				<div className="link-picker-row">
					<input type="search" value={query} onChange={event => setQuery(event.target.value)} spellCheck={false}
						aria-label={`${tab.label} 파일 검색`} placeholder="파일 이름으로 검색하거나 경로 입력" />
					<button type="submit" className="btn btn-primary" disabled={!typed}>연결</button>
					<button type="button" className="btn btn-secondary" onClick={() => link()}>찾아보기…</button>
				</div>
				{typed ? (
					<section className="link-suggest">
						<h4><span className="codicon codicon-search" aria-hidden="true" />검색 결과</h4>
						{current && !found.files.length ? <p className="link-suggest-none">검색 결과가 없습니다.</p>
							: <FileList label="검색 결과" items={found?.query ? found.files : []} onPick={link} />}
					</section>
				) : found ? (
					<section className="link-suggest">
						<h4><span className="codicon codicon-lightbulb" aria-hidden="true" />화면 이름으로 추천</h4>
						{found.suggestions.length ? <FileList label="추천 파일" items={found.suggestions} onPick={link} />
							: <p className="link-suggest-none">화면 이름과 맞는 파일이 없습니다.</p>}
					</section>
				) : <section className="link-suggest"><EmptyState compact kind="loading">추천 파일을 찾고 있습니다…</EmptyState></section>}
			</form>
		</div>
	);
}

function FileList({ label, items, onPick }: { label: string; items: LinkSuggestion[]; onPick: (file: string) => void }) {
	return (
		<ul aria-label={label}>
			{items.map(({ file, name, dir, role, fit }) => (
				<li key={file}>
					<button type="button" className={clsx('link-suggest-item', { fit })} title={file} onClick={() => onPick(file)}>
						<span className="codicon codicon-file-code" aria-hidden="true" />
						<span className="file-name">{name}</span>
						<span className="file-dir">{dir}</span>
						<span className="link-suggest-role">{role}</span>
					</button>
				</li>
			))}
		</ul>
	);
}
