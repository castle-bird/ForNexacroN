import { useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import type { KeyValue } from '../../core/apiTest';

export const statusClass = (status?: number) => status ? `s${Math.floor(status / 100)}xx` : 'failed';

export function ApiIcon({ name }: { name: string }) {
	return <span className={`codicon codicon-${name}`} aria-hidden="true" />;
}

/** tabs: 이름과 옆에 붙일 개수. 개수가 없으면 이름만 */
export function TabStrip<T extends string>({ id, label, tabs, value, onChange, end, children }: {
	id: string; label: string; tabs: ReadonlyArray<readonly [T, (number | string)?]>; value: T; onChange(tab: T): void; end?: ReactNode; children: ReactNode;
}) {
	return <>
		<div className="api-test-tabs">
			<div className="api-test-tablist" role="tablist" aria-label={label} onKeyDown={event => {
				const current = tabs.findIndex(([tab]) => tab === value);
				const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
					: event.key === 'ArrowLeft' ? (current + tabs.length - 1) % tabs.length
						: event.key === 'ArrowRight' ? (current + 1) % tabs.length : undefined;
				if (next === undefined) { return; }
				event.preventDefault();
				event.currentTarget.querySelectorAll('button')[next].focus();
				onChange(tabs[next][0]);
			}}>
				{tabs.map(([tab, count]) => <button key={tab} id={`${id}-${tab}`} type="button" role="tab" aria-controls={id}
					aria-selected={tab === value} tabIndex={tab === value ? 0 : -1} className={clsx({ active: tab === value })}
					onClick={() => onChange(tab)}>{tab}{count !== undefined && <span className="api-test-tab-count">{count}</span>}</button>)}
			</div>
			{end && <span className="api-test-tabs-end">{end}</span>}
		</div>
		<div id={id} className="api-test-tab-body" role="tabpanel" aria-labelledby={`${id}-${value}`}>{children}</div>
	</>;
}

/** 이름·값 행 표(Params·Headers·Form·공통 헤더). toggle: 행마다 보내기 체크 */
export function KeyValueTable<T extends KeyValue>({ rows, onChange, toggle, keyHint = '이름', valueHint = '값', addLabel }: {
	rows: T[]; onChange(rows: (T | KeyValue)[]): void; toggle?: boolean; keyHint?: string; valueHint?: string; addLabel: string;
}) {
	const set = (at: number, patch: Partial<KeyValue>) => onChange(rows.map((row, i) => i === at ? { ...row, ...patch } : row));
	return <div className="api-test-kv">
		{rows.map((row, i) => <div key={i} className={clsx('api-test-kv-row', { off: toggle && !row.enabled })}>
			{toggle && <input type="checkbox" checked={row.enabled} aria-label="보내기"
				title={row.enabled ? '보냅니다. 끄면 보내지 않습니다.' : '보내지 않습니다.'} onChange={event => set(i, { enabled: event.target.checked })} />}
			<input value={row.key} placeholder={keyHint} aria-label={keyHint} spellCheck={false} onChange={event => set(i, { key: event.target.value })} />
			{/* 한 줄 입력칸은 줄바꿈을 지우므로 여러 줄 값은 고치지 못하게 한다 */}
			<input value={row.value} placeholder={valueHint} aria-label={valueHint} spellCheck={false} readOnly={/[\r\n]/.test(row.value)}
				onChange={event => set(i, { value: event.target.value })} />
			<button type="button" className="icon codicon codicon-trash" title="행 삭제" aria-label="행 삭제" onClick={() => onChange(rows.filter((_, at) => at !== i))} />
		</div>)}
		<button type="button" className="api-test-add" onClick={() => onChange([...rows, { key: '', value: '', enabled: true }])}><ApiIcon name="add" />{addLabel}</button>
	</div>;
}

/** 요청 이름 고치기: Enter와 포커스 이동은 저장, Esc는 취소. entered는 Enter로 끝냈을 때 */
export function RenameInput({ name, className, onDone }: { name: string; className: string; onDone(name?: string, entered?: boolean): void }) {
	const [value, setValue] = useState(name);
	const done = useRef(false);
	const finish = (next?: string, entered?: boolean) => {
		if (done.current) { return; }
		done.current = true;
		onDone(next, entered);
	};
	return <input className={className} value={value} aria-label="요청 이름" autoFocus spellCheck={false}
		onFocus={event => event.currentTarget.select()} onChange={event => setValue(event.target.value)} onBlur={() => finish(value)}
		onKeyDown={event => {
			if (event.nativeEvent.isComposing) { return; }
			if (event.key === 'Enter') { event.preventDefault(); finish(value, true); }
			if (event.key === 'Escape') { event.stopPropagation(); finish(); }
		}} />;
}
