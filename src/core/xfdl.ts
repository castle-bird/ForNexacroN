import { DomHandler, type ChildNode, type Element, isTag } from 'domhandler';
import { Parser } from 'htmlparser2';

export interface TextEditPlan {
	start: number;
	end: number;
	text: string;
}

export interface ScriptBlock {
	/** `<Script ...>` 태그 시작 UTF-16 오프셋 */
	tagStart: number;
	/** `</Script>` 태그 끝 UTF-16 오프셋 (배타) */
	tagEnd: number;
	/** CDATA 내부(또는 태그 본문) 시작 오프셋 */
	contentStart: number;
	/** CDATA 내부(또는 태그 본문) 끝 오프셋 */
	contentEnd: number;
	/** 추출된 스크립트 본문 */
	text: string;
	/** CDATA로 감싸여 있는지 여부 */
	isCdata: boolean;
	/** 편집 불가 사유(주석/복수 CDATA/엔티티 혼재 등) */
	readonlyReason?: string;
}

/** UTF-8 BOM을 제거하고 `<FDL` 루트 요소로 시작하는지 확인한다. */
export function isXfdl(text: string): boolean {
	const cleaned = stripBom(text);
	const withoutProlog = cleaned.replace(/^(?:\s|<!--[\s\S]*?-->|<\?[\s\S]*?\?>)+/, '');
	return /^<FDL(?:\s|>|\/)/i.test(withoutProlog);
}

/** Studio가 저장하는 형식(UTF-8 BOM, CRLF)으로 빈 화면을 만든다. */
export function newFormXml(name: string, width: number, height: number, screenId?: string): string {
	const id = name.replace(/[^\p{L}\p{N}_]/gu, '_').replace(/^(?=\p{N})/u, '_');
	const size = `width="${width}" height="${height}"`;
	const screen = screenId ? ` screenid="${screenId}"` : '';
	return '\ufeff' + [
		'<?xml version="1.0" encoding="utf-8"?>',
		'<FDL version="2.1">',
		`  <Form id="${id}" ${size} titletext="${id}">`,
		'    <Layouts>',
		`      <Layout ${size}${screen}/>`,
		'    </Layouts>',
		'  </Form>',
		'</FDL>',
		'',
	].join('\r\n');
}

/** UTF-8 BOM이 있으면 제거한 문자열을 반환한다. */
export function stripBom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** 파싱된 XML DOM 수준에서 실제 `<!DOCTYPE` 지시자가 있는지 판별한다(CDATA 안 문자열 오탐 방지). */
function hasDoctypeNode(nodes: readonly ChildNode[]): boolean {
	for (const node of nodes) {
		if (node.type === 'directive' && 'name' in node && typeof node.name === 'string' && node.name.toLowerCase() === '!doctype') {
			return true;
		}
	}
	return false;
}

/** `htmlparser2` XML 모드로 정확한 UTF-16 인덱스를 가진 DOM 트리를 파싱한다. */
export function parseXmlDom(text: string): ChildNode[] {
	let nodes: ChildNode[] = [];
	const handler = new DomHandler((error, dom) => {
		if (error) {
			throw error;
		}
		nodes = dom;
	}, { withStartIndices: true, withEndIndices: true });
	const parser = new Parser(handler, { xmlMode: true, decodeEntities: false });
	parser.write(text);
	parser.end();
	return nodes;
}

/** `.xfdl`의 `<Form>/<Script>` 또는 `.xjs`의 루트 `<Script>` 블록을 추출한다. */
export function extractScriptBlock(text: string): ScriptBlock | undefined {
	const dom = parseXmlDom(text);
	const scriptEl = findScriptElement(dom);
	if (!scriptEl || scriptEl.startIndex === null || scriptEl.endIndex === null) {
		return undefined;
	}
	const tagStart = scriptEl.startIndex;
	const tagEnd = scriptEl.endIndex + 1;
	const rawTag = text.slice(tagStart, tagEnd);

	const openClose = findTagOpenEnd(rawTag);
	if (openClose < 0) {
		return undefined;
	}
	// 자체 닫힘 `<Script .../>`
	if (rawTag[openClose - 1] === '/') {
		return {
			tagStart,
			tagEnd,
			contentStart: tagStart,
			contentEnd: tagEnd,
			text: '',
			isCdata: false,
		};
	}

	const closeTagMatch = rawTag.match(/<\/Script\s*>$/);
	if (!closeTagMatch || closeTagMatch.index === undefined) {
		return undefined;
	}
	const innerStart = tagStart + openClose + 1;
	const innerEnd = tagStart + closeTagMatch.index;
	if (innerEnd < innerStart) {
		return undefined;
	}
	const inner = text.slice(innerStart, innerEnd);

	const cdataMatches = [...inner.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)];
	if (cdataMatches.length === 1) {
		const match = cdataMatches[0];
		const matchOffset = match.index ?? 0;
		const before = inner.slice(0, matchOffset);
		const after = inner.slice(matchOffset + match[0].length);
		if (before.trim().length > 0 || after.trim().length > 0) {
			return {
				tagStart,
				tagEnd,
				contentStart: innerStart,
				contentEnd: innerEnd,
				text: match[1],
				isCdata: true,
				readonlyReason: 'CDATA 앞뒤에 다른 텍스트나 주석이 섞여 있어 Script 탭에서는 읽기 전용입니다.',
			};
		}
		const contentStart = innerStart + matchOffset + '<![CDATA['.length;
		const contentEnd = contentStart + match[1].length;
		return {
			tagStart,
			tagEnd,
			contentStart,
			contentEnd,
			text: match[1],
			isCdata: true,
		};
	}

	if (cdataMatches.length > 1) {
		return {
			tagStart,
			tagEnd,
			contentStart: innerStart,
			contentEnd: innerEnd,
			text: cdataMatches.map(m => m[1]).join(''),
			isCdata: true,
			readonlyReason: 'Script 태그 안에 여러 CDATA 블록이 나뉘어 있어 읽기 전용입니다.',
		};
	}

	// 비-CDATA Script에 XML 주석·자식 태그·문자 참조가 섞여 있으면 원문 보존을 위해 읽기 전용으로 보호한다.
	const hasCommentOrTag = scriptEl.children.some(child => child.type === 'comment' || isTag(child));
	const hasEntity = /&(?:#\d+|#x[0-9a-fA-F]+|[A-Za-z][\w.-]*);/.test(inner);
	if (hasCommentOrTag || hasEntity) {
		return {
			tagStart,
			tagEnd,
			contentStart: innerStart,
			contentEnd: innerEnd,
			text: inner,
			isCdata: false,
			readonlyReason: 'CDATA 없이 XML 주석 또는 엔티티가 포함된 Script 블록은 원문 보호를 위해 읽기 전용입니다. Source 탭에서 수정해 주세요.',
		};
	}

	return {
		tagStart,
		tagEnd,
		contentStart: innerStart,
		contentEnd: innerEnd,
		text: inner,
		isCdata: false,
	};
}

/**
 * `.xfdl` 또는 `.xjs` 원문에서 `<Script>` 본문만 교체하거나 새 `<Script>` 블록을 삽입하는 최소 `TextEditPlan`을 계산한다.
 * XML 전체를 재직렬화하지 않으며, 파싱된 DOM 기준으로 실제 닫는 태그 위치를 검증한다.
 */
export function planScriptEdit(sourceText: string, nextScriptRaw: string): { edit?: TextEditPlan; error?: string } {
	const dom = parseXmlDom(sourceText);
	if (hasDoctypeNode(dom)) {
		return { error: 'DOCTYPE 선언이 있는 문서는 Source 탭에서 직접 수정해 주세요.' };
	}
	if (nextScriptRaw.includes(']]>')) {
		return { error: '스크립트 본문에 CDATA 종료 문자열("]]>")을 포함할 수 없습니다.' };
	}
	const eol = sourceText.includes('\r\n') ? '\r\n' : '\n';
	const nextScript = normalizeEol(nextScriptRaw, eol);

	const block = extractScriptBlock(sourceText);
	if (block) {
		if (block.readonlyReason) {
			return { error: block.readonlyReason };
		}
		if (block.isCdata) {
			const minimal = planMinimalReplace(sourceText.slice(block.contentStart, block.contentEnd), nextScript);
			if (!minimal) {
				return {};
			}
			return {
				edit: {
					start: block.contentStart + minimal.start,
					end: block.contentStart + minimal.end,
					text: minimal.text,
				},
			};
		}
		// 자체 닫힘 `<Script .../>` 또는 일반 텍스트 Script → CDATA로 감싼다
		if (block.contentStart === block.tagStart && block.contentEnd === block.tagEnd) {
			const openAttrs = sourceText.slice(block.tagStart, block.tagEnd).replace(/\s*\/>$/, '');
			return {
				edit: {
					start: block.tagStart,
					end: block.tagEnd,
					text: `${openAttrs}><![CDATA[${nextScript}]]></Script>`,
				},
			};
		}
		return {
			edit: {
				start: block.contentStart,
				end: block.contentEnd,
				text: `<![CDATA[${nextScript}]]>`,
			},
		};
	}

	// `<Script>`가 없는 `.xfdl` → 파싱된 실제 `<Form>` 요소의 닫는 태그 직전에 삽입 (주석 안 `</Form>` 오탐 차단)
	const formEl = findFormElement(dom);
	if (!formEl || formEl.startIndex === null || formEl.endIndex === null) {
		return { error: '유효한 <Form> 요소를 찾지 못해 Script 블록을 추가할 수 없습니다.' };
	}
	const formRaw = sourceText.slice(formEl.startIndex, formEl.endIndex + 1);
	const closeMatch = formRaw.match(/<\/Form\s*>$/);
	if (!closeMatch || closeMatch.index === undefined) {
		return { error: '<Form> 닫는 태그가 올바르지 않아 Script 블록을 추가할 수 없습니다. Source 탭에서 확인해 주세요.' };
	}
	const formClose = formEl.startIndex + closeMatch.index;
	const indent = detectChildIndent(sourceText, formClose);
	return {
		edit: {
			start: formClose,
			end: formClose,
			text: `${indent}<Script type="xscript5.1"><![CDATA[${nextScript}]]></Script>${eol}`,
		},
	};
}

/**
 * Source 탭 전체 텍스트를 대상 문서의 줄바꿈(CRLF/LF)에 맞춘 뒤 최소 교체 `TextEditPlan`을 계산한다.
 */
export function planSourceEdit(currentText: string, nextEditorText: string): TextEditPlan | undefined {
	const eol = currentText.includes('\r\n') ? '\r\n' : '\n';
	const normalizedNext = normalizeEol(nextEditorText, eol);
	return planMinimalReplace(currentText, normalizedNext);
}

/** 두 문자열의 공통 앞/뒤를 제외한 최소 교체 `TextEditPlan`을 만든다. */
export function planMinimalReplace(before: string, after: string): TextEditPlan | undefined {
	if (before === after) {
		return undefined;
	}
	let start = 0;
	const minLen = Math.min(before.length, after.length);
	while (start < minLen && before.charCodeAt(start) === after.charCodeAt(start)) {
		start++;
	}
	let endBefore = before.length;
	let endAfter = after.length;
	while (endBefore > start && endAfter > start && before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)) {
		endBefore--;
		endAfter--;
	}
	return {
		start,
		end: endBefore,
		text: after.slice(start, endAfter),
	};
}

function normalizeEol(text: string, eol: '\r\n' | '\n'): string {
	return eol === '\r\n' ? text.replace(/\r?\n/g, '\r\n') : text.replace(/\r\n/g, '\n');
}

/** 여는 XML 태그의 끝 `>` 위치를 따옴표(`"..."`, `'...'`)를 건너뛰며 찾는다. */
function findTagOpenEnd(rawTag: string): number {
	let quote: string | undefined;
	for (let i = 0; i < rawTag.length; i++) {
		const ch = rawTag[i];
		if (quote) {
			if (ch === quote) {
				quote = undefined;
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
		} else if (ch === '>') {
			return i;
		}
	}
	return -1;
}

function findFormElement(nodes: readonly ChildNode[]): Element | undefined {
	for (const node of nodes) {
		if (!isTag(node)) {
			continue;
		}
		if (node.name === 'Form') {
			return node;
		}
		if (node.name === 'FDL') {
			const nested = findFormElement(node.children);
			if (nested) {
				return nested;
			}
		}
	}
	return undefined;
}

function findScriptElement(nodes: readonly ChildNode[]): Element | undefined {
	for (const node of nodes) {
		if (!isTag(node)) {
			continue;
		}
		if (node.name === 'Script') {
			return node;
		}
		if (node.name === 'FDL' || node.name === 'Form') {
			const nested = findScriptElement(node.children);
			if (nested) {
				return nested;
			}
		}
	}
	return undefined;
}

function detectChildIndent(text: string, pos: number): string {
	const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
	const parentIndent = text.slice(lineStart, pos).match(/^[ \t]*/)?.[0] ?? '';
	return parentIndent + '  ';
}
