import { isHandlerName } from '../../core/eventHandler';
import type { MetaObject } from '../../core/metainfoTypes';
import { defaultEvent, eventMenuItems } from '../design/eventMenu';
import { SearchTable, type KvView } from './kvTable';
import { ValueCell } from './valueCell';

export function EventPanel({ target, element, object, view, setView, change, open }: {
	target: string;
	element: Element;
	object?: MetaObject;
	view: KvView;
	setView: (view: KvView) => void;
	change: (values: Record<string, string | undefined>) => void;
	open: (name: string) => void;
}) {
	const first = defaultEvent(element, object);
	const events = eventMenuItems(element, object).sort((a, b) => Number(!!b.handler) - Number(!!a.handler));
	return (
		<SearchTable hint="이벤트 검색" target={target} view={view} setView={setView} groups={[{
			name: 'Event',
			rows: events.map(({ name, handler = '', description }) => ({
				name, description, text: handler, set: !!handler,
				label: name === first ? <>{name}<span className="kv-tag" title="컴포넌트를 더블클릭하면 열리는 이벤트입니다.">기본</span></> : undefined,
				cell: (
					<div className="value-cell">
						<ValueCell label={name} value={handler} commit={next => change({ [name]: next || undefined })}
							validate={next => !next || isHandlerName(next) ? undefined : '함수 이름만 입력해 주세요.'} />
						<button type="button" className="icon script-btn codicon codicon-code" aria-label={name + ' 함수 열기'}
							title={handler ? '함수로 이동합니다.' : '함수를 만들어 연결합니다.'} onClick={() => open(name)} />
					</div>
				),
			})),
		}]} />
	);
}
