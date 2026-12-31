// From ForWebsquare5 v1.32.4 (src/core/javaImports.ts).
import type { TextEditPlan } from './xfdl';

const IMPORT = /^[ \t]*import[ \t]+[^;\r\n]+;/gm;
const PACKAGE = /^[ \t]*package[ \t]+[^;\r\n]+;/m;

const importsOf = (text: string) => [...text.matchAll(IMPORT)];
const key = (statement: string) => statement.replace(/\s+/g, ' ').trim();

/**
 * Organize imports 결과(organized)에서 원문(text)에 없는 import만 골라 넣는 편집(빈 범위 삽입). 없으면 undefined.
 * 안 쓰는 import 삭제·정렬은 하지 않는다: 쓰기 전에 미리 적어 둔 import가 사라지지 않게
 */
export function missingImportsEdit(text: string, organized: string): TextEditPlan | undefined {
	const have = new Set(importsOf(text).map(match => key(match[0])));
	const added = importsOf(organized).map(match => key(match[0])).filter(statement => !have.has(statement));
	if (!added.length) {
		return undefined;
	}
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const lines = [...new Set(added)].join(eol);
	const last = importsOf(text).at(-1);
	const pkg = PACKAGE.exec(text);
	const after = last ?? pkg;
	if (!after) {
		return { start: 0, end: 0, text: lines + eol + eol };
	}
	const at = after.index + after[0].length;
	return { start: at, end: at, text: (last ? eol : eol + eol) + lines };
}
