// From ForWebsquare5 2d25d28 (src/webview/ui/palette.tsx).
import { useState } from 'react';
import { clsx } from 'clsx';
import { componentIcon, paletteGroups } from '../../core/icons';
import { supportedTypes } from '../design/components';
import { useDesign } from '../design/designContext';
import { useEditorStore } from '../store';
import { setDragGhost } from './dragGhost';
import { EmptyState } from './emptyState';
import { useFavorites } from './favorites';

/** Drag data type of a Palette entry. The value is the component type. */
export const PALETTE_MIME = 'application/x-fnx-component';

function useEntries(query: string) {
	const registered = useEditorStore(state => state.project?.components);
	const meta = useEditorStore(state => state.meta);
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	return [...supportedTypes].filter(type => !registered?.length || registered.includes(type)).map(type => ({
		type,
		group: Object.keys(paletteGroups).find(name => paletteGroups[name].includes(type)) ?? 'Others',
		description: meta?.objects[meta.byShortName[type] ?? 'nexacro.' + type]?.description ?? '',
	})).filter(({ type, group, description }) => {
		const text = `${type} ${group} ${description}`.toLowerCase();
		return words.every(word => text.includes(word));
	});
}

type Entry = ReturnType<typeof useEntries>[number];

export function PalettePane() {
	const { form, tool, setTool } = useDesign();
	const [query, setQuery] = useState('');
	const [expanded, setExpanded] = useState<string[]>([]);
	const entries = useEntries(query);
	const { keys, toggle, handleProps, rowProps, dropClass } = useFavorites('paletteFavorites');
	const searching = Boolean(query.trim());
	const favorites = keys.flatMap(key => entries.find(entry => entry.type === key) ?? []);
	const groups = [...Object.keys(paletteGroups), 'Others'].flatMap(name => {
		const order = paletteGroups[name] ?? [];
		const items = entries.filter(entry => entry.group === name).sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
		return items.length ? { name, items } : [];
	});

	const row = ({ type, description }: Entry, sortable = false) => {
		const favorite = keys.includes(type);
		const icon = componentIcon(type);
		return (
			<div key={type} className={clsx('palette-row', sortable && ['palette-favorite-row', dropClass(type)])} {...sortable && rowProps(type)}>
				{sortable && (
					<button type="button" className="palette-drag-handle" title="끌거나 ↑↓ 키로 순서 변경" aria-label={`${type} 즐겨찾기 순서 변경`}
						{...handleProps(type, favorites.map(entry => entry.type))}>
						<span className="codicon codicon-gripper" aria-hidden="true" />
					</button>
				)}
				<button type="button" className="palette-component" data-type={type} title={description || type} aria-pressed={tool === type}
					disabled={!form} draggable={Boolean(form)} onClick={() => setTool(tool === type ? undefined : type)}
					onDragStart={event => {
						setTool(undefined);
						event.dataTransfer.effectAllowed = 'copy';
						event.dataTransfer.setData(PALETTE_MIME, type);
						setDragGhost(event.dataTransfer, icon, type);
					}}>
					<span className={'codicon codicon-' + icon} aria-hidden="true" /><span>{type}</span>
				</button>
				<button type="button" className="palette-star" aria-pressed={favorite} aria-label={`${type} 즐겨찾기 ${favorite ? '해제' : '추가'}`}
					title={favorite ? '즐겨찾기 해제' : '즐겨찾기 추가'} onClick={() => toggle(type)}>
					<span className={'codicon codicon-star-' + (favorite ? 'full' : 'empty')} aria-hidden="true" />
				</button>
			</div>
		);
	};

	return (
		<aside className="palette-pane" aria-label="Palette">
			<header><span>Palette</span></header>
			<div className="palette-search">
				<input type="search" aria-label="컴포넌트 검색" placeholder="이름·설명·묶음 검색" value={query} onChange={event => setQuery(event.target.value)} />
			</div>
			<div className="palette-list">
				<section className="palette-favorites" aria-label="즐겨찾기">
					<h2>즐겨찾기</h2>
					{favorites.length ? favorites.map(entry => row(entry, true)) : (
						<EmptyState compact kind={searching ? 'search' : 'empty'} icon={searching ? undefined : 'star-empty'}>
							{searching ? '검색 결과 없음' : '별을 눌러 추가'}
						</EmptyState>
					)}
				</section>
				{!groups.length && (
					<EmptyState kind={searching ? 'search' : 'empty'} hint={searching ? '다른 이름·설명·묶음으로 찾아 보세요' : undefined}>
						{searching ? '검색 결과 없음' : '넣을 수 있는 컴포넌트 없음'}
					</EmptyState>
				)}
				{groups.map(({ name, items }) => {
					const open = searching || expanded.includes(name);
					return (
						<section key={name}>
							<button type="button" className="palette-category" aria-expanded={open}
								onClick={() => setExpanded(open ? expanded.filter(item => item !== name) : [...expanded, name])}>
								<span className={'codicon codicon-chevron-' + (open ? 'down' : 'right')} aria-hidden="true" />{name}
							</button>
							<div hidden={!open}>{items.map(entry => row(entry))}</div>
						</section>
					);
				})}
			</div>
		</aside>
	);
}
