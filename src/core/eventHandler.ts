import { analyzeFormCalls } from './calls';
import { planAttributes } from './designEdit';
import { extractScriptBlock, planScriptEdit, type TextEditPlan } from './xfdl';

interface EventTarget {
	indices: number[];
	tag: string;
	name: string;
	handler: string;
	bound: boolean;
	eventType?: string;
}

export function isEventName(name: string): boolean {
	return /^(?:on|can)\w+$/.test(name);
}

export function isHandlerName(name: string): boolean {
	return /^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u.test(name);
}

export function planEventHandler(xml: string, target: EventTarget) {
	const { indices, tag, name, handler, bound, eventType } = target;
	if (!isEventName(name) || !isHandlerName(handler) || !/^\w+$/.test(tag)) {
		throw new Error('이벤트 함수 이름을 Source에서 확인해 주세요.');
	}
	const block = extractScriptBlock(xml);
	const script = block?.text ?? '';
	const existing = analyzeFormCalls(script).symbols.find(symbol => symbol.name === handler);
	const edits: TextEditPlan[] = [];
	if (!bound) {
		const binding = planAttributes(xml, indices, tag, { [name]: handler });
		if (!binding.length) {
			throw new Error('이벤트를 연결할 컴포넌트를 찾을 수 없습니다.');
		}
		edits.push(...binding);
	}
	if (existing) {
		return { edits, script, cursor: existing.start };
	}
	const eol = xml.includes('\r\n') ? '\r\n' : '\n';
	const type = eventType && /^nexacro\.\w+$/.test(eventType) ? ':' + eventType : '';
	const gap = script.length && !script.endsWith('\n') ? eol + eol : eol;
	const start = script + gap + 'this.' + handler + ' = function(obj:nexacro.' + tag + ',e' + type + ')' + eol + '{' + eol + '\t';
	const next = start + eol + '};' + eol;
	const result = planScriptEdit(xml, next);
	if (!result.edit) {
		throw new Error(result.error ?? '이벤트 함수를 만들 수 없습니다.');
	}
	edits.push(result.edit);
	return { edits, script: next, cursor: start.length };
}
