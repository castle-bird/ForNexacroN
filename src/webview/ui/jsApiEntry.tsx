// From ForWebsquare5 2d25d28 (src/webview/ui/jsApiPane.tsx).
import type { MouseEvent, ReactNode } from 'react';
import { clsx } from 'clsx';
import { jsApiLine, type JsApiItem } from '../../core/jsApi';
import { Highlight } from './highlight';
import { JsApiCard, type JsApiActions } from './jsApiCard';

interface JsApiEntryProps extends JsApiActions {
	item: JsApiItem;
	/** Identifies the row. A favourite is also listed in its own group. */
	rowKey: string;
	open: boolean;
	terms: readonly string[];
	favorite: boolean;
	onToggle: () => void;
	onFavorite: () => void;
	/** Drag handle of a row in the favourites. */
	handle?: ReactNode;
}

/** One function and, when it is open, its card. */
export function JsApiEntry({ item, rowKey, open, terms, favorite, onToggle, onFavorite, handle, ...actions }: JsApiEntryProps) {
	const { canInsert, onCopy, onInsert, onOpen } = actions;
	const line = jsApiLine(item, terms);
	const run = (action: () => void) => (event: MouseEvent) => {
		event.stopPropagation();
		action();
	};
	const star = {
		'aria-pressed': favorite, 'aria-label': `${item.name} 즐겨찾기 ${favorite ? '해제' : '추가'}`,
		title: favorite ? '즐겨찾기 해제' : '즐겨찾기 추가', onClick: run(onFavorite),
	};
	const row = (
		<div className={clsx('jsapi-row', { selected: open })} role="treeitem" tabIndex={0} aria-expanded={open} data-nav="item" data-id={rowKey}
			title={item.scope + item.name} onClick={onToggle}
			onKeyDown={event => {
				if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
					event.preventDefault();
					onToggle();
				}
			}}>
			<span className="codicon codicon-symbol-method jsapi-sym" aria-hidden="true" />
			<span className="jsapi-main">
				<span className="jsapi-label">
					{handle && <span className="jsapi-scope"><Highlight text={item.scope} terms={terms} /></span>}
					<span className="jsapi-name"><Highlight text={item.name} terms={terms} /></span>
					<span className="jsapi-params">(<Highlight text={item.params} terms={terms} />)</span>
				</span>
				{line.text && (
					<span className="jsapi-line">
						{line.tag && <span className="jsapi-line-tag"><Highlight text={line.tag} terms={terms} /></span>}
						<Highlight text={line.text} terms={terms} />
					</span>
				)}
			</span>
			<span className="jsapi-row-actions">
				<button type="button" tabIndex={-1} className="icon jsapi-act codicon codicon-copy" title="호출문 복사" aria-label={`${item.name} 호출문 복사`} onClick={run(onCopy)} />
				<button type="button" tabIndex={-1} className="icon jsapi-act codicon codicon-insert" aria-label={`${item.name} Script에 삽입`} disabled={!canInsert}
					title={canInsert ? 'Script 커서 위치에 삽입' : 'Script를 편집할 수 없습니다'} onClick={run(onInsert)} />
				{item.location && <button type="button" tabIndex={-1} className="icon jsapi-act codicon codicon-go-to-file" title="정의 열기" aria-label={`${item.name} 정의 열기`} onClick={run(onOpen)} />}
				{!handle && <button type="button" tabIndex={-1} className={clsx('icon jsapi-act jsapi-fav codicon', favorite ? 'codicon-star-full on' : 'codicon-star-empty')} {...star} />}
			</span>
		</div>
	);
	return (
		<>
			{handle ? (
				<div className="jsapi-favorite-row">
					{handle}
					{row}
					<button type="button" className="jsapi-star" {...star}><span className={'codicon codicon-star-' + (favorite ? 'full' : 'empty')} aria-hidden="true" /></button>
				</div>
			) : row}
			{open && <JsApiCard item={item} terms={terms} {...actions} />}
		</>
	);
}
