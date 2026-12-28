import { parser as jsParser } from '@lezer/javascript';
import type { JsVersion } from './protocol';

interface XscriptInclude {
	/** 따옴표 안의 원본 지정자 (예: `Base::common.xjs`) */
	specifier: string;
	prefix?: string;
	relPath: string;
	hasSemicolon: boolean;
	start: number;
	end: number;
	specStart: number;
	specEnd: number;
}

interface XscriptParamType {
	name: string;
	typeName: string;
	from: number;
	to: number;
	/** 이 파라미터가 속한 함수의 스코프 범위(다른 함수로 타입 누출 방지) */
	scopeFrom: number;
	scopeTo: number;
}

export interface PreprocessedXscript {
	/** 원문과 UTF-16 길이가 1:1 동일한 표준 JS (acorn 파싱용) */
	js: string;
	includes: XscriptInclude[];
	paramTypes: XscriptParamType[];
	varTypeAnnotations: Array<{ from: number; to: number; text: string }>;
}

export interface XscriptDiagnostic {
	from: number;
	to: number;
	severity: 'error' | 'warning';
	code: string;
	message: string;
}

const tsParser = jsParser.configure({ dialect: 'ts' });

const FUNCTION_NODES = new Set([
	'FunctionExpression',
	'FunctionDeclaration',
	'ArrowFunction',
	'MethodDeclaration',
]);

/**
 * Lezer TypeScript/JavaScript CST를 이용해 `xscript5.1`의 파라미터/반환 타입 표기와
 * `include "Prefix::file.xjs";` 문장을 원문과 **정확히 같은 UTF-16 길이의 공백(개행 유지)**으로 치환한다.
 */
export function preprocessXscript(source: string): PreprocessedXscript {
	const tree = tsParser.parse(source);
	const blanks: Array<{ from: number; to: number }> = [];
	const paramTypes: XscriptParamType[] = [];
	const varTypeAnnotations: Array<{ from: number; to: number; text: string }> = [];
	const includes: XscriptInclude[] = [];

	const cursor = tree.cursor();
	do {
		if (cursor.name === 'TypeAnnotation') {
			const parentName = cursor.node.parent?.name ?? '';
			const from = cursor.from;
			const to = cursor.to;
			const raw = source.slice(from, to);
			if (parentName === 'VariableDeclaration') {
				varTypeAnnotations.push({ from, to, text: raw });
				blanks.push({ from, to });
			} else {
				blanks.push({ from, to });
				const prev = cursor.node.prevSibling;
				if (prev && prev.name === 'VariableDefinition') {
					const paramName = source.slice(prev.from, prev.to).trim();
					// 주석 제거 후 타입명만 추출 (`obj:/*hint*/nexacro.Button` 대응)
					const typeName = raw
						.replace(/\/\*[\s\S]*?\*\//g, '')
						.replace(/\/\/[^\r\n]*/g, '')
						.replace(/^:\s*/, '')
						.trim();
					const fnScope = findEnclosingFunctionRange(cursor.node);
					if (paramName && typeName && fnScope) {
						paramTypes.push({
							name: paramName,
							typeName,
							from,
							to,
							scopeFrom: fnScope.from,
							scopeTo: fnScope.to,
						});
					}
				}
			}
		}
	} while (cursor.next());

	const nonCodeRanges: Array<{ from: number; to: number }> = [];
	const skipCursor = tree.cursor();
	do {
		if (
			skipCursor.name === 'LineComment'
			|| skipCursor.name === 'BlockComment'
			|| skipCursor.name === 'String'
			|| skipCursor.name === 'TemplateString'
			|| skipCursor.name === 'RegExp'
		) {
			nonCodeRanges.push({ from: skipCursor.from, to: skipCursor.to });
		}
	} while (skipCursor.next());

	// 주석이 섞인 `include /*note*/ "lib::a.xjs" /*note*/ ;`까지 허용
	const includeRe = /\binclude(?:[ \t]|\/\*[\s\S]*?\*\/)+(["'])([^"'\r\n]+)\1((?:[ \t]|\/\*[\s\S]*?\*\/)*;)?/g;
	for (const match of source.matchAll(includeRe)) {
		const start = match.index ?? 0;
		const end = start + match[0].length;
		if (isInsideAny(start, nonCodeRanges)) {
			continue;
		}
		if (start > 0 && source[start - 1] === '.') {
			continue;
		}
		const specifier = match[2];
		const sepIdx = specifier.indexOf('::');
		const prefix = sepIdx > 0 ? specifier.slice(0, sepIdx) : undefined;
		const relPath = sepIdx > 0 ? specifier.slice(sepIdx + 2) : specifier;
		const quoteIdx = match[0].indexOf(match[1]);
		const specStart = start + quoteIdx + 1;
		const specEnd = specStart + specifier.length;
		includes.push({
			specifier,
			prefix,
			relPath,
			hasSemicolon: Boolean(match[3]),
			start,
			end,
			specStart,
			specEnd,
		});
		// 문장 구조를 보존하기 위해 끝 자리에 `;`를 남긴 동일 길이 공백으로 치환(`if (x) include ...; next();` AST 변형 방지)
		blanks.push({ from: start, to: end });
	}

	const js = applyBlanksPreservingNewlines(source, blanks, includes);
	return { js, includes, paramTypes, varTypeAnnotations };
}

/**
 * `nexacrodeploy.exe` 실측 결과를 기준으로 `xscript5.1` 호환성 경고를 반환한다.
 * 이미 전처리된 결과를 넘기면 중복 파싱을 생략한다.
 */
export function lintXscript(source: string, jsVersion: JsVersion, preprocessed?: PreprocessedXscript): XscriptDiagnostic[] {
	const diagnostics: XscriptDiagnostic[] = [];
	const pre = preprocessed ?? preprocessXscript(source);

	for (const item of pre.varTypeAnnotations) {
		diagnostics.push({
			from: item.from,
			to: item.to,
			severity: 'error',
			code: 'xscript-var-type',
			message: 'xscript5.1 컴파일러는 변수 선언 타입 표기(var x:Type)를 지원하지 않습니다. 함수 파라미터 타입만 사용할 수 있습니다.',
		});
	}

	for (const inc of pre.includes) {
		if (!inc.hasSemicolon) {
			diagnostics.push({
				from: inc.start,
				to: inc.end,
				severity: 'error',
				code: 'xscript-include-semicolon',
				message: 'include 문장 끝에는 세미콜론(;)이 필요합니다.',
			});
		}
		if (!inc.prefix) {
			diagnostics.push({
				from: inc.specStart,
				to: inc.specEnd,
				severity: 'warning',
				code: 'xscript-include-prefix',
				message: '서비스 접두사(예: lib::common.xjs)가 없는 include는 초기 빌드에서 의존 .xjs.js가 생성되지 않을 수 있습니다.',
			});
		}
	}

	const tree = tsParser.parse(pre.js);
	const cursor = tree.cursor();
	do {
		const name = cursor.name;
		if (name === '?.') {
			diagnostics.push({
				from: cursor.from,
				to: cursor.to,
				severity: 'error',
				code: 'xscript-optional-chaining',
				message: 'nexacrodeploy.exe는 옵셔널 체이닝(?.) 구문을 지원하지 않습니다.',
			});
		} else if (name === 'LogicOp' && pre.js.slice(cursor.from, cursor.to) === '??') {
			diagnostics.push({
				from: cursor.from,
				to: cursor.to,
				severity: 'error',
				code: 'xscript-nullish-coalescing',
				message: 'nexacrodeploy.exe는 Null 병합 연산자(??)를 지원하지 않습니다.',
			});
		} else if (
			name === 'Spread'
			&& (cursor.node.parent?.name === 'ObjectExpression'
				|| (cursor.node.parent?.name === 'Property' && cursor.node.parent.parent?.name === 'ObjectExpression'))
		) {
			diagnostics.push({
				from: cursor.from,
				to: cursor.to,
				severity: 'error',
				code: 'xscript-object-spread',
				message: 'nexacrodeploy.exe는 객체 전개({ ...obj }) 구문을 지원하지 않습니다.',
			});
		} else if (jsVersion === 'es5') {
			if (name === 'const' || name === 'let') {
				diagnostics.push({
					from: cursor.from,
					to: cursor.to,
					severity: 'error',
					code: 'xscript-es5-decl',
					message: `ES5 모드에서는 '${name}' 대신 'var'를 사용해야 합니다(또는 jsVersion 설정을 es2015로 변경).`,
				});
			} else if (name === 'Arrow') {
				diagnostics.push({
					from: cursor.from,
					to: cursor.to,
					severity: 'error',
					code: 'xscript-es5-arrow',
					message: 'ES5 모드에서는 화살표 함수(=>)를 사용할 수 없습니다.',
				});
			} else if (name === 'TemplateString') {
				diagnostics.push({
					from: cursor.from,
					to: cursor.to,
					severity: 'error',
					code: 'xscript-es5-template',
					message: 'ES5 모드에서는 템플릿 문자열(`...`)을 사용할 수 없습니다.',
				});
			} else if (name === 'ClassDeclaration' || name === 'ClassExpression') {
				diagnostics.push({
					from: cursor.from,
					to: Math.min(cursor.to, cursor.from + 5),
					severity: 'error',
					code: 'xscript-es5-class',
					message: 'ES5 모드에서는 class 구문을 사용할 수 없습니다.',
				});
			} else if (name === 'async' || name === 'AwaitExpression') {
				diagnostics.push({
					from: cursor.from,
					to: Math.min(cursor.to, cursor.from + 5),
					severity: 'error',
					code: 'xscript-es5-async',
					message: 'ES5 모드에서는 async/await 구문을 사용할 수 없습니다.',
				});
			} else if (name === 'Spread') {
				diagnostics.push({
					from: cursor.from,
					to: cursor.to,
					severity: 'error',
					code: 'xscript-es5-spread',
					message: 'ES5 모드에서는 전개 연산자(...)를 사용할 수 없습니다.',
				});
			} else if (name === 'ArrayPattern' || name === 'ObjectPattern') {
				diagnostics.push({
					from: cursor.from,
					to: cursor.to,
					severity: 'error',
					code: 'xscript-es5-destructuring',
					message: 'ES5 모드에서는 구조 분해 할당을 사용할 수 없습니다.',
				});
			} else if (name === 'ParamList') {
				// 기본값 파라미터 (`function(a = 1)`) 검사
				let child = cursor.node.firstChild;
				while (child) {
					if (child.name === 'Equals') {
						diagnostics.push({
							from: child.from,
							to: child.to,
							severity: 'error',
							code: 'xscript-es5-default-param',
							message: 'ES5 모드에서는 기본값 파라미터를 사용할 수 없습니다.',
						});
					}
					child = child.nextSibling;
				}
			}
		}
	} while (cursor.next());

	return diagnostics;
}

function findEnclosingFunctionRange(node: { parent: unknown; from: number; to: number }): { from: number; to: number } | undefined {
	let cur = node.parent as { name?: string; from: number; to: number; parent?: unknown } | null | undefined;
	while (cur) {
		if (cur.name && FUNCTION_NODES.has(cur.name)) {
			return { from: cur.from, to: cur.to };
		}
		cur = cur.parent as { name?: string; from: number; to: number; parent?: unknown } | null | undefined;
	}
	return undefined;
}

function isInsideAny(pos: number, ranges: ReadonlyArray<{ from: number; to: number }>): boolean {
	for (const range of ranges) {
		if (pos >= range.from && pos < range.to) {
			return true;
		}
	}
	return false;
}

function applyBlanksPreservingNewlines(
	source: string,
	ranges: ReadonlyArray<{ from: number; to: number }>,
	includes: readonly XscriptInclude[],
): string {
	if (ranges.length === 0) {
		return source;
	}
	const includeStarts = new Set(includes.map(inc => inc.start));
	const sorted = [...ranges].sort((a, b) => a.from - b.from);
	const parts: string[] = [];
	let pos = 0;
	for (const range of sorted) {
		const from = Math.max(pos, range.from);
		const to = Math.max(from, range.to);
		if (from > pos) {
			parts.push(source.slice(pos, from));
		}
		if (to > from) {
			const blanked = source.slice(from, to).replace(/[^\r\n]/g, ' ');
			if (includeStarts.has(from) && blanked.length >= 1) {
				// 빈 문장(`;`)으로 치환해 `if (cond) include ...; next();`의 문장 경계를 유지한다
				parts.push(blanked.slice(0, -1) + ';');
			} else {
				parts.push(blanked);
			}
		}
		pos = to;
	}
	if (pos < source.length) {
		parts.push(source.slice(pos));
	}
	return parts.join('');
}
