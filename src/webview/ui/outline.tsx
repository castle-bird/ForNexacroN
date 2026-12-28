import { useEffect, useRef, useState } from 'react';
import { defaults, type Component } from './componentTools';

interface OutlineProps {
	form: Element;
	items: Component[];
	selected: string[];
	select: (item?: Component) => void;
}

export function Outline({ form, items, selected, select }: OutlineProps) {
	const [query, setQuery] = useState('');
	const [collapsed, setCollapsed] = useState(new Set<string>());
	const tree = useRef<HTMLDivElement>(null);
	const filter = query.trim().toLowerCase();
	const primary = selected[0];

	useEffect(() => {
		tree.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
	}, [primary]);

	function branch(item: Component) {
		const { element, key } = item;
		const type = element.tagName;
		const children = item.children.map(branch).filter(Boolean);
		const matches = (element.id + ' ' + type).toLowerCase().includes(filter);
		if (!matches && !children.length) {
			return null;
		}
		const expanded = !!filter || !collapsed.has(key) || primary?.startsWith(key + '/') === true;
		const hidden = element.getAttribute('visible') === 'false';
		const readonly = !defaults.has(type);
		return (
			<li key={key}>
				<div className="fnx-tree-row" data-selected={selected.includes(key)}>
					{children.length > 0 ? (
						<button type="button" className="fnx-disclosure" aria-expanded={expanded}
							aria-label={element.id + ' 하위 요소'} disabled={!!filter}
							onClick={() => {
								const next = new Set(collapsed);
								if (expanded) {
									if (primary?.startsWith(key + '/')) {
										select(item);
									}
									next.add(key);
								} else {
									next.delete(key);
								}
								setCollapsed(next);
							}}>
							{expanded ? '▾' : '▸'}
						</button>
					) : <span className="fnx-disclosure" />}
					<button type="button" data-outline={key} aria-current={primary === key}
						onClick={() => select(item)} title={key}>
						<span>{element.id}</span>
						<small>{type}{hidden && ' · 숨김'}{readonly && ' · 읽기 전용'}</small>
					</button>
				</div>
				{expanded && children.length > 0 && <ul>{children}</ul>}
			</li>
		);
	}

	const rows = items.map(branch).filter(Boolean);
	const extra = [...form.querySelectorAll('Trigger, Action, Model, PanelItem')]
		.filter(node => !node.parentElement?.matches('Layout'))
		.map(node => [node.tagName, node.id || node.getAttribute('componentid') || node.getAttribute('name')].join(' '))
		.filter(label => label.toLowerCase().includes(filter));
	return (
		<section className="fnx-outline">
			<strong>Outline</strong>
			<input className="fnx-api-search" placeholder="ID 또는 유형 검색" aria-label="Outline 검색"
				value={query} onChange={event => setQuery(event.target.value)} />
			<div className="fnx-tree" ref={tree}>
				<button type="button" className="fnx-tree-root" onClick={() => select()}>{form.id} · Form</button>
				<ul>{rows}</ul>
				{extra.map((label, index) => <div className="fnx-api-empty" key={index}>{label} · 읽기 전용</div>)}
				{filter && !rows.length && !extra.length && <div className="fnx-api-empty">검색 결과가 없습니다.</div>}
			</div>
		</section>
	);
}
