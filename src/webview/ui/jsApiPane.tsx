// From ForWebsquare5 2d25d28 (src/webview/ui/jsApiPane.tsx).
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { clsx } from 'clsx';
import { filterJsApi, jsApiGroups, searchTerms, type JsApiGroup, type JsApiItem } from '../../core/jsApi';
import { componentIcon } from '../../core/icons';
import type { Component } from '../design/components';
import { useDesign } from '../design/designContext';
import { post } from '../host';
import { notify, useEditorStore } from '../store';
import { EmptyState } from './emptyState';
import { useFavorites } from './favorites';
import { Highlight } from './highlight';
import { JsApiEntry } from './jsApiEntry';
import { moveInTree } from './jsApiKeys';
import type { JsApiView } from './jsApiView';

const FAVORITES = '★';
const rowKey = (group: string, item: JsApiItem) => `${group}\n${item.id}`;

const iconOf = ({ kind, label }: JsApiGroup) => kind === 'file' ? 'file-code' : kind === 'component' ? componentIcon(label)
	: kind === 'form' ? componentIcon('Form') : 'symbol-namespace';

function copy(text: string) {
	void navigator.clipboard.writeText(text).then(() => notify('복사했습니다: ' + text), () => notify('복사하지 못했습니다.', true));
}

/** Included functions, `this`, `nexacro` and the types used in the form. A selected component stands for its type. */
function useGroups() {
	const meta = useEditorStore(state => state.meta);
	const includes = useEditorStore(state => state.includes);
	const { form, active } = useDesign();
	return useMemo(() => {
		const used = new Map<string, string>();
		const add = ({ element, path, children }: Component) => {
			// A Tabpage is reached through its Tab and has no methods of its own to look up.
			if (element.tagName !== 'Tabpage' && !used.has(element.tagName)) {
				used.set(element.tagName, path);
			}
			children.forEach(add);
		};
		if (active) {
			add({ ...active, children: [] });
		}
		form?.items.forEach(add);
		for (const object of form?.element.querySelectorAll(':scope > Objects > [id]') ?? []) {
			if (!used.has(object.tagName)) {
				used.set(object.tagName, object.id);
			}
		}
		const types = [...used].map(([type, path]) => ({ type, path })).sort((a, b) => a.type.localeCompare(b.type));
		return jsApiGroups(includes, meta, types);
	}, [meta, includes, form, active]);
}

export function JsApiPane({ view, canInsert, onInsert, onOpenInclude, onClose }: {
	view: JsApiView;
	canInsert: boolean;
	onInsert: (text: string) => void;
	onOpenInclude: (specifier: string, line?: number) => void;
	onClose: () => void;
}) {
	const font = useEditorStore(state => state.view.panelFont);
	const metaSource = useEditorStore(state => state.metaSource);
	const { query, selected } = view;
	const list = useRef<HTMLDivElement>(null);
	const all = useGroups();
	const terms = useMemo(() => searchTerms(query), [query]);
	const groups = useMemo(() => filterJsApi(all, terms), [all, terms]);
	const { keys, toggle, handleProps, rowProps, dropClass } = useFavorites('jsApiFavorites');
	const count = (list: JsApiGroup[]) => list.reduce((sum, group) => sum + group.items.length, 0);
	const items = groups.flatMap(group => group.items);
	const favorites = keys.flatMap(key => items.find(item => item.id === key) ?? []);

	useEffect(() => {
		list.current?.querySelector('.jsapi-entry.open')?.scrollIntoView({ block: 'nearest' });
	}, [selected]);

	const entry = (group: string, item: JsApiItem) => {
		const key = rowKey(group, item);
		const open = selected === key;
		const sortable = group === FAVORITES;
		return (
			<div key={key} className={clsx('jsapi-entry', { open }, sortable && ['jsapi-favorite-entry', dropClass(item.id)])} {...sortable && rowProps(item.id)}>
				<JsApiEntry item={item} rowKey={key} open={open} terms={terms} favorite={keys.includes(item.id)} canInsert={canInsert}
					onToggle={() => view.setSelected(open ? undefined : key)} onFavorite={() => toggle(item.id)}
					onCopy={() => copy(item.call)} onInsert={() => onInsert(item.call)}
					onOpen={() => item.location && onOpenInclude(item.location.specifier, item.location.line)}
					handle={sortable && (
						<button type="button" className="jsapi-drag-handle" title="끌거나 ↑↓ 키로 순서 변경" aria-label={`${item.name} 즐겨찾기 순서 변경`}
							{...handleProps(item.id, favorites.map(favorite => favorite.id))}>
							<span className="codicon codicon-gripper" aria-hidden="true" />
						</button>
					)} />
			</div>
		);
	};

	/** Enter in the search field opens the first result and moves to it. */
	const openFirst = () => {
		const [group] = groups;
		if (!group?.items.length) {
			return;
		}
		if (!favorites.length && !view.isOpen(group.key)) {
			view.toggle(group.key);
		}
		view.setSelected(favorites.length ? rowKey(FAVORITES, favorites[0]) : rowKey(group.key, group.items[0]));
		requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('.jsapi-row.selected')?.focus());
	};
	const onSearchKey = (event: KeyboardEvent) => {
		if (event.nativeEvent.isComposing) {
			return;
		}
		const actions: Record<string, (() => void) | undefined> = {
			Escape: query ? () => view.search('') : undefined,
			Enter: openFirst,
			ArrowDown: () => list.current?.querySelector<HTMLElement>('[data-nav]')?.focus(),
		};
		if (actions[event.key]) {
			event.preventDefault();
			event.stopPropagation();
			actions[event.key]!();
		}
	};

	return (
		<aside className="script-jsapi" data-panel-font={font} aria-label="JS API" data-testid="js-api-pane">
			<div className="jsapi-pane">
				<div className="jsapi-title">
					<span className="jsapi-title-text">JS API</span>
					<span className="jsapi-count" title={terms.length ? '검색 결과 / 전체' : '전체 함수'}>{terms.length ? `${count(groups)} / ${count(all)}` : count(all)}</span>
					<button type="button" className="icon codicon codicon-expand-all" title="모두 펼치기" aria-label="모두 펼치기" onClick={() => view.setAll(true)} />
					<button type="button" className="icon codicon codicon-collapse-all" title="모두 접기" aria-label="모두 접기" onClick={() => view.setAll(false)} />
					<button type="button" className="icon codicon codicon-close" title="JS API 닫기" aria-label="JS API 닫기" onClick={onClose} />
				</div>
				<div className="palette-search jsapi-search">
					<input type="search" value={query} placeholder="함수명·설명·파라미터 검색" aria-label="JS API 검색"
						onChange={event => view.search(event.target.value)} onKeyDown={onSearchKey} />
				</div>
				<div className="jsapi-list" ref={list} role="tree" aria-label="JS API 목록" onKeyDown={event => moveInTree(event, view)}>
					<section className="jsapi-favorites" aria-label="즐겨찾기">
						<h2>즐겨찾기</h2>
						{favorites.length ? <div>{favorites.map(item => entry(FAVORITES, item))}</div> : (
							<EmptyState compact kind={terms.length ? 'search' : 'empty'} icon={terms.length ? undefined : 'star-empty'}>
								{terms.length ? '검색 결과 없음' : '별을 눌러 추가'}
							</EmptyState>
						)}
					</section>
					{terms.length > 0 && !groups.length && <EmptyState kind="search" hint="Esc로 검색을 지울 수 있습니다">검색 결과 없음</EmptyState>}
					{groups.map(group => {
						const open = view.isOpen(group.key);
						return (
							<div key={group.key} className="jsapi-group" role="none">
								<div className="jsapi-group-head">
									<button type="button" className="jsapi-group-row" role="treeitem" aria-expanded={open} data-nav="group" data-group={group.key}
										title={group.kind === 'file' ? group.key : group.hint} onClick={() => view.toggle(group.key)}>
										<span className={'codicon jsapi-chev codicon-chevron-' + (open ? 'down' : 'right')} aria-hidden="true" />
										<span className={'codicon jsapi-group-icon codicon-' + iconOf(group)} aria-hidden="true" />
										<span className="jsapi-group-label">
											<span className="jsapi-group-name"><Highlight text={group.label} terms={terms} /></span>
											{group.hint && <span className="jsapi-group-hint">{group.hint}</span>}
										</span>
										{group.missing ? <span className="jsapi-missing">파일 없음</span> : <span className="jsapi-group-count">{group.items.length}</span>}
									</button>
									{group.kind === 'file' && !group.missing && (
										<button type="button" className="icon jsapi-act codicon codicon-go-to-file" title="파일 열기" aria-label={`${group.label} 열기`}
											onClick={() => onOpenInclude(group.key)} />
									)}
								</div>
								{open && <div className="jsapi-items" role="group">{group.items.map(item => entry(group.key, item))}</div>}
							</div>
						);
					})}
					{metaSource === 'loading' && <EmptyState compact kind="loading">SDK API를 불러오고 있습니다…</EmptyState>}
					{metaSource === 'missing' && (
						<EmptyState icon="settings-gear" hint={<button type="button" className="btn btn-secondary" onClick={() => post({ type: 'openSetting', item: 'setup' })}>환경 설정</button>}>
							Nexacro N SDK를 찾으면 this·nexacro·컴포넌트 API도 표시합니다
						</EmptyState>
					)}
				</div>
			</div>
		</aside>
	);
}
