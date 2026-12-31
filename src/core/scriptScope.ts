// Script의 한 자리가 무엇을 가리키는지 찾는다. 자동완성, 호버, 인자 도움말이 같이 쓰고 화면(CodeMirror)과 `.xjs`(VS Code)가 공유한다
import { parser } from '@lezer/javascript';
import type { SyntaxNode, Tree } from '@lezer/common';
import { scriptFunctions } from './calls';
import { nexacroApi, resolveMetaObject } from './metaLookup';
import type { MetaObject, SdkMetaIndex } from './metainfoTypes';
import type { IncludedScriptInfo, ScriptSymbolInfo } from './protocol';
import { extractFormMembers } from './scriptMembers';
import { preprocessXscript } from './xscript';

export interface ScriptScope {
	meta?: SdkMetaIndex;
	/** include한 파일과 프로젝트의 공통 스크립트 */
	includes: readonly IncludedScriptInfo[];
	/** 화면 원문. `.xjs`에는 없다 */
	formXml?: string;
}

/** 함수와 그 함수가 있는 곳. 현재 Script면 file이 없다 */
export interface FoundFunction { symbol: ScriptSymbolInfo; file?: IncludedScriptInfo }

const chain = /(?:^|[^.\w$\p{L}])([\p{L}_$][\p{L}\w$]*(?:\.[\p{L}_$][\p{L}\w$]*)*)\.([\p{L}_$][\p{L}\w$]*)?$/u;
const typescript = parser.configure({ dialect: 'ts' });

let parsed: { script: string; tree: Tree; symbols?: ScriptSymbolInfo[]; types?: ReturnType<typeof preprocessXscript>['paramTypes'] } | undefined;
/** 한 번 입력할 때 여러 기능이 같은 Script를 묻는다 */
function parse(script: string) {
	return parsed?.script === script ? parsed : parsed = { script, tree: typescript.parse(script) };
}

export const nodeAt = (script: string, pos: number): SyntaxNode => parse(script).tree.resolveInner(pos, -1);

const closed = (token: string) => /^(?:\/\*[^]*\*\/|\/.+\/\w*|(["'`])[^]*\1)$/.test(token) && token !== '/*/';

/** 주석이나 문자열 안이면 코드가 아니다 */
export function isCode(script: string, pos: number): boolean {
	for (let node: SyntaxNode | null = nodeAt(script, pos); node; node = node.parent) {
		if (/Comment$|^(?:String|TemplateString|RegExp)$/.test(node.name)) {
			// 닫은 뒤의 자리는 코드다. 줄 주석은 줄 끝까지고, 닫지 않은 것은 안에 오류가 있다
			return node.to === pos && node.name !== 'LineComment' && !node.lastChild?.type.isError && closed(script.slice(node.from, pos));
		}
		if (node.name === 'Interpolation') { return true; }
	}
	return true;
}

/** 커서 앞의 `this.Grid00.se`를 `this.Grid00`과 `se`로 나눈다 */
export function memberBefore(script: string, pos: number): { owner: string; typed: string } | undefined {
	const match = chain.exec(script.slice(script.lastIndexOf('\n', pos - 1) + 1, pos));
	return match ? { owner: match[1], typed: match[2] ?? '' } : undefined;
}

export function localFunctions(script: string): ScriptSymbolInfo[] {
	const file = parse(script);
	return file.symbols ??= scriptFunctions(script);
}

/** 이 이름의 함수. onForm(`this.`)이면 전역 함수는 빼고, 이름만 있으면 `this.`을 빠뜨린 것도 찾는다 */
export function findFunction(script: string, name: string, { includes }: ScriptScope, onForm: boolean): FoundFunction | undefined {
	const own = localFunctions(script).find(symbol => symbol.name === name);
	if (own) { return { symbol: own }; }
	for (const file of includes) {
		const symbol = file.symbols.find(item => item.name === name && !(onForm && item.global));
		if (symbol) { return { symbol, file }; }
	}
}

/** `obj:nexacro.Button` 같은 인자 형식. 가장 안쪽 함수의 것을 쓴다 */
export function parameterType(script: string, name: string, pos: number): string | undefined {
	const file = parse(script);
	return (file.types ??= preprocessXscript(script).paramTypes)
		.filter(item => item.name === name && pos >= item.scopeFrom && pos <= item.scopeTo)
		.sort((a, b) => (a.scopeTo - a.scopeFrom) - (b.scopeTo - b.scopeFrom))[0]?.typeName;
}

const functionAt = (script: string, pos: number) => {
	let node: SyntaxNode | null = nodeAt(script, pos);
	while (node && !/^(?:Function|ArrowFunction|MethodDeclaration)/.test(node.name)) { node = node.parent; }
	return node;
};

/** `var grid = this.Grid00;`처럼 화면 객체를 담은 변수를 원래 경로로 바꾼다. 다른 함수 안의 같은 이름은 다른 변수다 */
function aliasOf(script: string, name: string, pos: number): string | undefined {
	const pattern = new RegExp(`(?:^|[^.\\w$])${name.replace(/\$/g, '\\$&')}\\s*=\\s*(this(?:\\.[\\p{L}\\w$]+)+)\\s*(?=[;,\\r\\n]|$)`, 'gu');
	return [...script.slice(0, pos).matchAll(pattern)].reverse().find(({ index, 0: text }) => {
		const at = index + text.trimEnd().length;
		const scope = functionAt(script, at);
		return isCode(script, at) && (!scope || (scope.from <= pos && pos <= scope.to));
	})?.[1];
}

/** `this.Div00.form`, `nexacro`, `obj`의 형식 이름 */
export function typeOf(script: string, owner: string, pos: number, { formXml }: ScriptScope): string | undefined {
	if (owner === 'this') { return 'Form'; }
	if (owner === 'nexacro') { return 'NexacroAPI'; }
	const local = !owner.includes('.');
	const declared = local ? parameterType(script, owner, pos) : undefined;
	const path = owner.startsWith('this.') ? owner : local && !declared ? aliasOf(script, owner, pos) : undefined;
	return declared ?? (path && formXml ? extractFormMembers(formXml).typeByPath.get(path.slice(5)) : undefined);
}

export function objectOf({ meta }: ScriptScope, type: string | undefined): MetaObject | undefined {
	return meta && type ? type === 'NexacroAPI' ? nexacroApi(meta) : resolveMetaObject(meta, type) : undefined;
}
