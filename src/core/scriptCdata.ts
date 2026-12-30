import type { ScriptBlock } from './xfdl';

const CDATA_SPLIT = ']]><![CDATA[';

/** CDATA 내부에 `]]>`가 들어가면 표준 XML 방식으로 분할 이스케이프한다. */
export function encodeCdata(text: string): string {
	return text.replaceAll(']]>', ']]]]><![CDATA[>');
}

/** 스크립트 본문 오프셋을 원본 XML 오프셋으로 변환한다(`]]><![CDATA[` 분할 포함). */
export function scriptOffsetToXml(sourceText: string, block: ScriptBlock, scriptOffset: number): number {
	const raw = sourceText.slice(block.contentStart, block.contentEnd);
	if (raw.length === block.text.length) {
		return block.contentStart + scriptOffset;
	}
	let xmlPos = 0;
	let scriptPos = 0;
	while (xmlPos < raw.length) {
		const split = raw.indexOf(CDATA_SPLIT, xmlPos);
		const segLen = (split < 0 ? raw.length : split) - xmlPos;
		if (scriptOffset <= scriptPos + segLen) {
			return block.contentStart + xmlPos + (scriptOffset - scriptPos);
		}
		scriptPos += segLen;
		xmlPos = split + CDATA_SPLIT.length;
	}
	return block.contentEnd;
}

/** 원본 XML 오프셋을 스크립트 본문 오프셋으로 변환한다(`]]><![CDATA[` 분할 포함). */
export function xmlOffsetToScript(sourceText: string, block: ScriptBlock, xmlOffset: number): number {
	const rel = xmlOffset - block.contentStart;
	const raw = sourceText.slice(block.contentStart, block.contentEnd);
	if (raw.length === block.text.length) {
		return rel;
	}
	let xmlPos = 0;
	let scriptPos = 0;
	while (xmlPos < raw.length) {
		const split = raw.indexOf(CDATA_SPLIT, xmlPos);
		const segEnd = split < 0 ? raw.length : split;
		if (rel <= segEnd) {
			return scriptPos + Math.max(0, rel - xmlPos);
		}
		scriptPos += segEnd - xmlPos;
		if (rel < segEnd + CDATA_SPLIT.length) {
			return scriptPos;
		}
		xmlPos = segEnd + CDATA_SPLIT.length;
	}
	return block.text.length;
}

export function extractCdataScript(inner: string, innerStart: number, innerEnd: number, tagStart: number, tagEnd: number): ScriptBlock | undefined {
	const cdataMatches = [...inner.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)];
	if (!cdataMatches.length) {
		return;
	}
	const firstOffset = cdataMatches[0].index;
	const last = cdataMatches[cdataMatches.length - 1];
	const lastEnd = last.index + last[0].length;
	const adjacent = cdataMatches.slice(1).every((match, index) => {
		const previous = cdataMatches[index];
		return previous.index + previous[0].length === match.index;
	});
	const text = cdataMatches.map(match => match[1]).join('');
	const hasSurroundingText = inner.slice(0, firstOffset).trim() || inner.slice(lastEnd).trim();
	const readonlyReason = !adjacent ? 'Script 태그 안에 여러 CDATA 블록이 나뉘어 있어 읽기 전용입니다.'
		: hasSurroundingText ? 'CDATA 앞뒤에 다른 텍스트나 주석이 섞여 있어 Script 탭에서는 읽기 전용입니다.'
			: undefined;
	if (readonlyReason) {
		return { tagStart, tagEnd, contentStart: innerStart, contentEnd: innerEnd, text, isCdata: true, readonlyReason };
	}
	return {
		tagStart,
		tagEnd,
		contentStart: innerStart + firstOffset + '<![CDATA['.length,
		contentEnd: innerStart + lastEnd - ']]>'.length,
		text,
		isCdata: true,
	};
}
