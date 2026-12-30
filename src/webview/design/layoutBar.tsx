import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useEditorStore } from '../store';
import { useDesign } from './designContext';
import type { FormModel } from './formModel';

const pressed = { background: 'var(--vscode-button-background, #0078d4)', color: 'var(--vscode-button-foreground, #fff)' };

/** Layouts and steps of the Form, shown above the canvas. */
export function LayoutBar() {
	const { form, showStep } = useDesign();
	const setActiveLayout = useEditorStore(state => state.setActiveLayout);
	const [adding, setAdding] = useState(false);
	const barRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!adding) {
			return;
		}
		const closeOutside = (event: PointerEvent) => {
			if (barRef.current && !event.composedPath().includes(barRef.current)) {
				setAdding(false);
			}
		};
		window.addEventListener('pointerdown', closeOutside, true);
		return () => window.removeEventListener('pointerdown', closeOutside, true);
	}, [adding]);

	if (!form?.activeLayout) {
		return null;
	}
	const { layouts, activeLayout, stepCount, stepIndex } = form;
	return (
		<>
			<div ref={barRef} className="grid-bar" role="toolbar" aria-label="Layout">
				{layouts.length > 1 && (
					<>
						<span className="grid-bar-label">Layout</span>
						<select aria-label="Layout" title="편집할 레이아웃" style={{ width: 'auto', maxWidth: 170 }} value={activeLayout.name}
							onChange={event => setActiveLayout(event.target.value)}>
							{layouts.map(({ name, label, width, height }, index) => <option key={index} value={name}>{label} ({width}×{height})</option>)}
						</select>
					</>
				)}
				{adding && <NewLayout form={form} close={() => setAdding(false)} />}
				<button type="button" className="icon" title="보조 레이아웃 추가" aria-label="보조 레이아웃 추가" aria-expanded={adding} onClick={() => setAdding(!adding)}>
					<span className="codicon codicon-device-mobile" aria-hidden="true" />
					<span className="codicon codicon-add" aria-hidden="true" />
				</button>
			</div>
			{stepCount > 1 && (
				<div className="grid-bar" role="toolbar" aria-label="Step">
					<span className="grid-bar-label">Step</span>
					<span className="segmented" style={{ height: 22, alignSelf: 'center' }}>
						{Array.from({ length: stepCount }, (_, index) => (
							<button key={index} type="button" title={'Step ' + index + ' 보기'} aria-label={'Step ' + index} aria-pressed={index === stepIndex}
								style={index === stepIndex ? { padding: '0 9px', ...pressed } : { padding: '0 9px' }} onClick={() => showStep(index)}>{index}</button>
						))}
					</span>
				</div>
			)}
		</>
	);
}

function NewLayout({ form, close }: { form: FormModel; close: () => void }) {
	const { addLayout } = useDesign();
	const [name, setName] = useState(() => {
		const used = form.layouts.map(layout => layout.name);
		let free = 'Mobile';
		for (let n = 1; used.includes(free); n++) {
			free = 'Mobile' + n;
		}
		return free;
	});
	const [width, setWidth] = useState('480');
	const [height, setHeight] = useState('800');

	function save() {
		if (addLayout(name, Number(width), Number(height))) {
			close();
		}
	}

	function onKeyDown(event: KeyboardEvent) {
		event.stopPropagation();
		if (event.key === 'Escape') {
			close();
		} else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
			save();
		}
	}

	const shared = { type: 'text', spellCheck: false, title: 'Enter로 추가, Esc로 취소합니다.', onKeyDown };
	return (
		<>
			<input {...shared} autoFocus aria-label="새 레이아웃 이름" value={name} onChange={event => setName(event.target.value)} onFocus={event => event.currentTarget.select()} />
			<input {...shared} inputMode="numeric" aria-label="새 레이아웃 너비" style={{ width: 52 }} value={width} onChange={event => setWidth(event.target.value)} />
			<input {...shared} inputMode="numeric" aria-label="새 레이아웃 높이" style={{ width: 52 }} value={height} onChange={event => setHeight(event.target.value)} />
			<button type="button" className="icon codicon codicon-check" title="추가" aria-label="레이아웃 추가 확인" onClick={save} />
		</>
	);
}

/** Tells that only overrides are written while an auxiliary Layout is shown. */
export function AuxiliaryBanner() {
	const { form } = useDesign();
	const setActiveLayout = useEditorStore(state => state.setActiveLayout);
	if (!form?.isAuxiliaryLayout) {
		return null;
	}
	return (
		<div className="fnx-banner" role="status" data-testid="auxiliary-banner" style={{ background: 'var(--vscode-editorWidget-background)', borderBottom: '1px solid var(--vscode-panel-border)' }}>
			<span>보조 레이아웃({form.activeLayout?.name}) 편집 중입니다. 기존 컴포넌트의 위치와 속성만 오버라이드할 수 있습니다.</span>
			<button type="button" className="btn-tool" style={{ flex: 'none', whiteSpace: 'nowrap' }} onClick={() => setActiveLayout('')}>
				<span className="codicon codicon-discard" aria-hidden="true" />기본 레이아웃으로
			</button>
		</div>
	);
}
