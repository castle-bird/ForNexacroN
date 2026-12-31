// From ForWebsquare5 2d25d28 (src/webview/editor/xmlSupport.ts, lint.ts, completions.ts).
// XML 편집기(Source, 연결한 XML) 공통: 이미 있는 닫는 태그 건너뛰기, 형식 오류 표시, 속성 설명
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { linter } from '@codemirror/lint';
import { Prec, type EditorState, type Extension } from '@codemirror/state';
import { EditorView, hoverTooltip } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { resolveMetaObject } from '../../core/metaLookup';
import { enumChoices, type SdkMetaIndex } from '../../core/metainfoTypes';
import { findXmlProblem } from '../../core/xmlLint';
import { helpDom } from './helpDom';

/** pos를 내용으로 감싼 가장 안쪽 요소(시작 태그가 pos 앞에서 끝나고 아직 닫히지 않음) */
function openElementAt(state: EditorState, pos: number): SyntaxNode | undefined {
	const tree = ensureSyntaxTree(state, pos, 50) ?? syntaxTree(state);
	for (let node: SyntaxNode | null = tree.resolveInner(pos, -1); node; node = node.parent) {
		const open = node.firstChild, close = node.lastChild;
		if (node.name === 'Element' && open?.name === 'OpenTag' && open.to <= pos && !(close?.name === 'CloseTag' && close.to <= pos)) {
			return node;
		}
	}
	return undefined;
}

/**
 * `</`를 칠 때 닫는 태그가 바로 뒤에 있으면 새로 만들지 않고 그 태그 뒤로 간다. 그냥 두면 `</</update>`가 된다.
 * 바로 뒤가 바깥 요소의 닫는 태그면(`<if><where>a|</if>`) 자동 닫기가 안쪽 요소를 닫게 둔다
 */
export const skipExistingCloseTag: Extension = Prec.high(EditorView.inputHandler.of((view, from, to, text) => {
	const { state } = view;
	if (text !== '/' || from !== to || view.composing || state.readOnly || state.sliceDoc(from - 1, from) !== '<') {
		return false;
	}
	// 방금 친 `<`가 없던 모양으로 읽는다
	const pos = from - 1, before = state.update({ changes: { from: pos, to: from } }).state;
	const close = openElementAt(before, pos)?.lastChild;
	if (close?.name !== 'CloseTag' || close.from !== pos) {
		return false;
	}
	view.dispatch({ changes: { from: pos, to: from }, selection: { anchor: close.to }, userEvent: 'input.type' });
	return true;
}));

export const xmlLint: Extension = linter(view => {
	const problem = findXmlProblem(view.state.doc.toString());
	return problem ? [{ ...problem, severity: 'error' }] : [];
}, { delay: 500 });

/** 태그와 속성, 이벤트 이름에 SDK 설명과 고를 수 있는 값을 보여 준다 */
export const xmlHover = (getMeta: () => SdkMetaIndex | undefined): Extension => hoverTooltip((view, pos, side) => {
	const meta = getMeta();
	const node = syntaxTree(view.state).resolveInner(pos, side);
	const tag = node.name === 'TagName' ? node : node.name === 'AttributeName' ? node.parent?.parent?.getChild('TagName') : undefined;
	const text = (part: SyntaxNode) => view.state.sliceDoc(part.from, part.to);
	const object = meta && tag ? resolveMetaObject(meta, text(tag)) : undefined;
	if (!meta || !object) {
		return null;
	}
	let help = { title: object.shortName, body: object.description };
	if (node !== tag) {
		const name = text(node);
		const property = object.properties.find(item => item.name === name);
		const event = object.events.find(item => item.name === name);
		if (!property && !event) {
			return null;
		}
		const values = property && enumChoices(property, meta.enums, '').choices?.map(choice => choice.name).join(' | ');
		help = {
			title: event?.syntax || name + (property?.edittype ? ' : ' + property.edittype : ''),
			body: [(property ?? event)!.description, values && '값: ' + values, property?.defaultvalue && '기본값: ' + property.defaultvalue].filter(Boolean).join('\n'),
		};
	}
	return help.body || node !== tag ? { pos: node.from, end: node.to, above: true, create: () => ({ dom: helpDom(help) }) } : null;
});
