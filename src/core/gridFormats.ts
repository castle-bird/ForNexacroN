import { applyPlans, elementRange, insertChildren, planAttributes, removeElement } from './designEdit';
import { gridFormatXml } from './gridCreate';
import { resolveFormat } from './gridModel';
import { childPath, requireGrid, sectionXml } from './gridXml';
import type { TextEditPlan } from './xfdl';

export function planAddFormat(xml: string, gridPath: number[], newId: string, copyFromId?: string): TextEditPlan[] {
	const model = requireGrid(xml, gridPath);
	if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(newId)) {
		throw new Error('형식 이름은 문자 또는 밑줄로 시작하고 문자, 숫자, 밑줄만 사용할 수 있습니다.');
	}
	if (model.formats.some(format => format.id === newId)) {
		throw new Error('이미 같은 이름의 형식이 있습니다.');
	}
	const source = copyFromId === undefined ? resolveFormat(model) : model.formats.find(format => format.id === copyFromId);
	if (copyFromId !== undefined && !source) {
		throw new Error('복사할 Grid 형식을 찾을 수 없습니다.');
	}
	let lines: string[];
	if (source) {
		const range = elementRange(xml, source.path, 'Format');
		if (!range) {
			throw new Error('복사할 Grid 형식의 원문을 찾을 수 없습니다.');
		}
		const edits = planAttributes(xml, source.path, 'Format', { id: newId }).map(edit => ({
			...edit, start: edit.start - range.start, end: edit.end - range.start,
		}));
		if (!edits.length) {
			throw new Error('복사할 Grid 형식의 이름을 수정할 수 없습니다.');
		}
		lines = [applyPlans(xml.slice(range.start, range.end), edits)];
	} else {
		lines = gridFormatXml(newId, { columns: 1, headRows: 0, bodyRows: 1, summaryRows: 0 });
	}
	const formats = childPath(xml, gridPath, 'Formats');
	return formats ? insertChildren(xml, formats, 'Formats', lines)
		: insertChildren(xml, gridPath, 'Grid', sectionXml('Formats', lines));
}

export function planDeleteFormat(xml: string, gridPath: number[], formatId: string): TextEditPlan[] {
	const model = requireGrid(xml, gridPath);
	const target = model.formats.find(format => format.id === formatId);
	if (!target) {
		throw new Error('삭제할 Grid 형식을 찾을 수 없습니다.');
	}
	const formats = model.formats.filter(format => format !== target);
	if (!formats.length) {
		throw new Error('마지막 형식은 삭제할 수 없습니다.');
	}
	const removal = removeElement(xml, target.path, 'Format');
	const edits = removal ? [removal] : [];
	if (model.formatid === formatId) {
		const fallback = resolveFormat({ ...model, formats, formatid: '' });
		edits.push(...planAttributes(xml, gridPath, 'Grid', { formatid: fallback?.id }));
	}
	return edits;
}

export function planSetFormatId(xml: string, gridPath: number[], formatId: string): TextEditPlan[] {
	const model = requireGrid(xml, gridPath);
	if (!model.formats.some(format => format.id === formatId)) {
		throw new Error('전환할 Grid 형식을 찾을 수 없습니다.');
	}
	return planAttributes(xml, gridPath, 'Grid', { formatid: formatId });
}
