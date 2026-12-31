// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesDiagram.tsx).
// ERD 도구 줄과 도움말
import { Fragment, type ReactNode } from 'react';
import { Panel } from '@xyflow/react';
import { clsx } from 'clsx';
import { isCardShape, SHAPES } from '../../core/tables';
import { shapeIcon } from './usedTablesCards';
import type { Tool } from './usedTablesEdit';

const codicon = (name: string) => <span className={`codicon codicon-${name}`} aria-hidden="true" />;
/** 앞의 여덟 개는 숫자 키 1~8(테이블·메모·그룹 + 그림 도형 5종) */
export const TOOLS: { tool: Tool; label: string; icon: ReactNode }[] = [
	{ tool: 'table', label: '테이블', icon: codicon('table') },
	{ tool: 'memo', label: '메모', icon: codicon('note') },
	{ tool: 'group', label: '그룹', icon: codicon('layers') },
	...SHAPES.map(([kind, label]) => ({ tool: kind, label, icon: shapeIcon(kind) })),
];
const SHAPES_FROM = 3;
const KEYS = 8;
const isCardTool = (tool: Tool) => tool !== 'table' && tool !== 'memo' && tool !== 'group' && isCardShape(tool);
const CARDS_FROM = TOOLS.findIndex(({ tool }) => isCardTool(tool));

export function Toolbar({ placing, onPick, undo, redo, help, onHelp }: {
	placing?: Tool;
	onPick(tool: Tool): void;
	/** 없으면 되돌릴 것이 없다 */
	undo?(): void;
	redo?(): void;
	help: boolean;
	onHelp(): void;
}) {
	return <Panel position="top-left" className="flow-toolbar">
		{TOOLS.map(({ tool, label, icon }, i) => {
			const withText = i < SHAPES_FROM || isCardTool(tool);
			return <Fragment key={tool}>
				{(i === SHAPES_FROM || i === CARDS_FROM) && <span className="flow-sep" />}
				<button type="button" className={clsx('flow-tool', { 'with-text': withText })} title={`${label}${i < KEYS ? ` (${i + 1})` : ''} — 그림을 클릭한 자리에`}
					aria-label={label} aria-pressed={placing === tool} onClick={() => onPick(tool)}>
					{icon}{withText && <span>{label}</span>}{i < KEYS && <span className="tool-key">{i + 1}</span>}
				</button>
			</Fragment>;
		})}
		<span className="flow-sep" />
		<button type="button" className="flow-tool" title="되돌리기 (Ctrl+Z)" aria-label="되돌리기" disabled={!undo} onClick={undo}>{codicon('discard')}</button>
		<button type="button" className="flow-tool" title="다시 실행 (Ctrl+Y)" aria-label="다시 실행" disabled={!redo} onClick={redo}>{codicon('redo')}</button>
		<span className="flow-sep" />
		<button type="button" className="flow-tool" title="도움말" aria-label="도움말" aria-pressed={help} onClick={onHelp}>{codicon('question')}</button>
	</Panel>;
}

const Row = ({ name, children }: { name: ReactNode; children: ReactNode }) => <p><b>{name}</b><span>{children}</span></p>;

export function HelpPanel() {
	return <Panel position="top-left" className="flow-help">
		<header className="flow-help-header">{codicon('lightbulb')}<div><strong>ERD 사용 안내</strong><span>주요 조작과 단축키</span></div></header>
		<div className="flow-help-content">
			<section><h3>시작하기</h3>
				<Row name="도구 선택 후 클릭"><kbd>1–8</kbd> 선택 · <kbd>Esc</kbd> 해제</Row>
				<Row name="빈 곳 더블클릭">테이블 추가</Row>
				<Row name="우클릭">추가 · 색 · 화살표 · 삭제 · 이미지로 저장</Row>
			</section>
			<section><h3>편집과 연결</h3>
				<Row name="글자 더블클릭"><kbd>Enter</kbd> 반영 · <kbd>Tab</kbd> 다음 칸 · <kbd>Esc</kbd> 취소</Row>
				<Row name="테이블 컬럼">PK 클릭으로 전환 · 마지막 칸에서 <kbd>Tab</kbd> 추가</Row>
				<Row name="박스·도형 연결">옆 점에서 끌어 연결 · 선 우클릭으로 화살표, 더블클릭으로 글자 편집</Row>
				<Row name="도형 편집">더블클릭: 글자 · 손잡이: 크기 · 우클릭: 모양과 색</Row>
			</section>
			<section><h3>선택과 화면 이동</h3>
				<Row name="여러 개 선택">빈 곳 끌기 · 우클릭으로 그룹화 · 그룹 이름을 끌어 함께 이동</Row>
				<Row name="위치 조정">방향키: 한 칸 · <kbd>Shift</kbd> + 방향키: 네 칸 · 끌어서 정렬</Row>
				<Row name="화면 이동">휠 · 가운데 버튼 / <kbd>Space</kbd> + 끌기 · <kbd>Ctrl</kbd> + 휠: 확대·축소</Row>
			</section>
			<section><h3>단축키</h3>
				<Row name={<kbd>Delete</kbd>}>선택 항목 삭제</Row>
				<Row name={<><kbd>Ctrl</kbd> + <kbd>C / X / V / D</kbd></>}>복사 · 잘라내기 · 마우스 위치에 붙여넣기 · 복제</Row>
				<Row name={<><kbd>Ctrl</kbd> + <kbd>Z / Y</kbd></>}>되돌리기 · 다시 실행</Row>
			</section>
		</div>
	</Panel>;
}
