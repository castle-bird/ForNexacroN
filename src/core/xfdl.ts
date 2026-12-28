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
	/** 편집 불가 사유(주석/복수 CDATA 혼재 등) */
	readonlyReason?: string;
}

/** UTF-8 BOM을 제거하고 `<FDL` 루트 요소로 시작하는지 확인한다. */
export function isXfdl(text: string): boolean {
	const cleaned = stripBom(text);
	const withoutProlog = cleaned.replace(/^(?:\s|<!--[\s\S]*?-->|<\?[\s\S]*?\?>)+/, '');
	return /^<FDL(?:\s|>|\/)/i.test(withoutProlog);
}

/** UTF-8 BOM이 있으면 제거한 문자열을 반환한다. */
export function stripBom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** DOCTYPE 선언이 포함된 문서인지 판별한다(구조 편집 거부 대상). */
function hasDoctype(text: string): boolean {
	return /<!DOCTYPE\b/i.test(text);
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

	// 자체 닫힘 `<Script .../>`
	const openClose = rawTag.indexOf('>');
	if (openClose < 0 || rawTag[openClose - 1] === '/') {
		return {
			tagStart,
			tagEnd,
			contentStart: tagStart,
			contentEnd: tagEnd,
			text: '',
			isCdata: false,
		};
	}

	const closeTagIndex = rawTag.lastIndexOf('</');
	if (closeTagIndex < 0) {
		return undefined;
	}
	const innerStart = tagStart + openClose + 1;
	const innerEnd = tagStart + closeTagIndex;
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
 * XML 전체를 재직렬화하지 않으며, CDATA 종료 문자열(`]]>`)이 들어 있으면 편집을 거부한다.
 */
export function planScriptEdit(sourceText: string, nextScript: string): { edit?: TextEditPlan; error?: string } {
	if (hasDoctype(sourceText)) {
		return { error: 'DOCTYPE 선언이 있는 문서는 Source 탭에서 직접 수정해 주세요.' };
	}
	if (nextScript.includes(']]>')) {
		return { error: '스크립트 본문에 CDATA 종료 문자열("]]>")을 포함할 수 없습니다.' };
	}
	const block = extractScriptBlock(sourceText);
	if (block) {
		if (block.readonlyReason) {
			return { error: block.readonlyReason };
		}
		if (block.isCdata) {
			return {
				edit: {
					start: block.contentStart,
					end: block.contentEnd,
					text: nextScript,
				},
			};
		}
		// 자체 닫힘 `<Script .../>` 또는 일반 텍스트 Script → CDATA로 안전하게 감싼다
		const eol = sourceText.includes('\r\n') ? '\r\n' : '\n';
		if (block.contentStart === block.tagStart && block.contentEnd === block.tagEnd) {
			const openAttrs = sourceText.slice(block.tagStart, block.tagEnd).replace(/\s*\/>$/, '');
			return {
				edit: {
					start: block.tagStart,
					end: block.tagEnd,
					text: `${openAttrs}><![CDATA[${eol}${nextScript}${eol}]]></Script>`,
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

	// `<Script>`가 없는 `.xfdl` → `</Form>` 닫는 태그 직전에 삽입
	const formClose = sourceText.lastIndexOf('</Form>');
	if (formClose < 0) {
		return { error: '<Form> 닫는 태그를 찾지 못해 Script 블록을 추가할 수 없습니다.' };
	}
	const eol = sourceText.includes('\r\n') ? '\r\n' : '\n';
	const indent = detectChildIndent(sourceText, formClose);
	return {
		edit: {
			start: formClose,
			end: formClose,
			text: `${indent}<Script type="xscript5.1"><![CDATA[${eol}${nextScript}${eol}]]></Script>${eol}`,
		},
	};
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

function findScriptElement(nodes: ChildNode[]): Element | undefined {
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
