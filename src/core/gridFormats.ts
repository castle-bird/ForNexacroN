import { applyPlans, elementRange, encodeAttribute, insertChildren, planAttributes, removeElement } from './designEdit';
import { gridFormatXml } from './gridCreate';
import { parseFormatsDraft, resolveFormat, type GridModel } from './gridModel';
import { childPath, requireGrid, sectionXml } from './gridXml';
import type { TextEditPlan } from './xfdl';
import { planXfdlFormat } from './xfdlFormat';

function checkNewId(model: GridModel, newId: string) {
	if (!newId.trim()) {
		throw new Error('Grid 형식 이름을 입력해 주세요.');
	}
	if (model.formats.some(format => format.id === newId)) {
		throw new Error('이미 같은 이름의 형식이 있습니다.');
	}
}

function insertFormat(xml: string, gridPath: number[], lines: string[]) {
	const formats = childPath(xml, gridPath, 'Formats');
	return formats ? insertChildren(xml, formats, 'Formats', lines)
		: insertChildren(xml, gridPath, 'Grid', sectionXml('Formats', lines));
}

export function planAddFormat(xml: string, gridPath: number[], newId: string, copyFromId?: string): TextEditPlan[] {
	const model = requireGrid(xml, gridPath);
	if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(newId)) {
		throw new Error('형식 이름은 문자 또는 밑줄로 시작하고 문자, 숫자, 밑줄만 사용할 수 있습니다.');
	}
	checkNewId(model, newId);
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
	return insertFormat(xml, gridPath, lines);
}

export function planAddEmptyFormat(xml: string, gridPath: number[], newId: string): TextEditPlan[] {
	checkNewId(requireGrid(xml, gridPath), newId);
	return insertFormat(xml, gridPath, sectionXml('Format', ['<Columns/>', '<Rows/>'], ` id="${encodeAttribute(newId)}"`));
}

export function planRenameFormat(xml: string, gridPath: number[], oldId: string, newId: string): TextEditPlan[] {
	const model = requireGrid(xml, gridPath);
	const target = model.formats.find(format => format.id === oldId);
	if (!target) {
		throw new Error('이름을 바꿀 Grid 형식을 찾을 수 없습니다.');
	}
	if (oldId === newId && newId.trim()) {
		return [];
	}
	checkNewId(model, newId);
	return [
		...planAttributes(xml, target.path, 'Format', { id: newId }),
		...(model.formatid === oldId ? planAttributes(xml, gridPath, 'Grid', { formatid: newId }) : []),
	];
}

/** `formatid` and `binddataset` of the Grid stay as they are when they are not given. */
export function planReplaceFormats(xml: string, gridPath: number[], formatsXml: string, formatid?: string, binddataset?: string): TextEditPlan[] {
	requireGrid(xml, gridPath);
	const source = formatsXml.trim();
	const draft = parseFormatsDraft(source);
	if ('error' in draft) {
		throw new Error(draft.error);
	}
	const grid = elementRange(xml, gridPath, 'Grid')!;
	const path = childPath(xml, gridPath, 'Formats');
	const range = path && elementRange(xml, path, 'Formats');
	const lineIndent = (start: number) => /^[\t ]*/.exec(xml.slice(xml.lastIndexOf('\n', start) + 1))![0];
	const parentIndent = lineIndent(grid.start);
	const existingIndent = range && lineIndent(range.start);
	const existingUnit = existingIndent?.startsWith(parentIndent) ? existingIndent.slice(parentIndent.length) : '';
	const unit = existingUnit || (parentIndent.includes('\t') ? '\t' : '  ');
	const edited = reindentFormats(source, parentIndent + unit, unit, xml.includes('\r\n') ? '\r\n' : '\n');
	const edits = range ? [{ ...range, text: edited }] : insertChildren(xml, gridPath, 'Grid', [edited]);
	const attributes = {
		...formatid === undefined ? {} : { formatid: formatid || undefined },
		...binddataset === undefined ? {} : { binddataset: binddataset || undefined },
	};
	for (const attribute of planAttributes(xml, gridPath, 'Grid', attributes)) {
		const sameStart = edits.find(edit => edit.start === attribute.start && attribute.start === attribute.end);
		if (sameStart) {
			sameStart.text = attribute.text + sameStart.text;
		} else {
			edits.push(attribute);
		}
	}
	return edits;
}

function reindentFormats(source: string, indent: string, unit: string, eol: string) {
	const edits = planXfdlFormat(source, indent, unit, eol);
	if (!edits) {
		throw new Error('올바른 <Formats> XML을 입력해 주세요.');
	}
	return applyPlans(source, edits);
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
