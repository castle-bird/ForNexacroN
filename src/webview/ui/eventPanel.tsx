import { useState } from 'react';
import type { MetaObject } from '../../core/metainfoTypes';

export function EventPanel({ element, object, open }: { element: Element; object?: MetaObject; open: (name: string) => void }) {
	const [filter, setFilter] = useState('');
	const events = new Map(object?.events.map(event => [event.name, event.description]));
	const names = new Set([...events.keys(), ...element.getAttributeNames().filter(name => /^(?:on|can)\w+$/.test(name))]);
	if (object?.dblclickEvent) {
		names.add(object.dblclickEvent);
	}
	if (!names.size) {
		names.add('onclick');
	}
	const visible = [...names].filter(name =>
		(name + ' ' + (element.getAttribute(name) ?? '')).toLowerCase().includes(filter.toLowerCase()))
		.sort((a, b) => Number(element.hasAttribute(b)) - Number(element.hasAttribute(a)) || a.localeCompare(b));
	return (
		<div className="fnx-events">
			<div className="fnx-property-type">{element.tagName} · {element.id}</div>
			<input className="fnx-api-search" aria-label="이벤트 검색" placeholder="이벤트 또는 함수 검색"
				value={filter} onChange={event => setFilter(event.target.value)} />
			{visible.map(name => (
				<button key={name} title={events.get(name)} onClick={() => open(name)}>
					<span>{name}</span>
					<span>{element.getAttribute(name) || '+ 생성'}</span>
				</button>
			))}
			{!visible.length && <div className="fnx-api-empty">검색 결과가 없습니다.</div>}
		</div>
	);
}
