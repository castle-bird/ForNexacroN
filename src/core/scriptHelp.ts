import type { SyntaxNode } from '@lezer/common';
import { parseJsDoc } from './jsDoc';
import type { MetaArgument, MetaMethod } from './metainfoTypes';
import type { SignatureInfo } from './protocol';
import { extractFormMembers } from './scriptMembers';
import { findFunction, isCode, memberBefore, nodeAt, objectOf, parameterType, typeOf, type FoundFunction, type ScriptScope } from './scriptScope';

export interface ScriptHelp {
	from: number;
	to: number;
	title: string;
	body: string;
	args: MetaArgument[];
}
type Description = Omit<ScriptHelp, 'from' | 'to'>;

const letter = /[\p{L}\w$]/u;

function describeFunction({ symbol, file }: FoundFunction): Description {
	const { description, args } = parseJsDoc(symbol.doc, symbol.params);
	return { title: `${symbol.name}(${symbol.params.join(', ')})${file ? ' — ' + file.specifier : ''}`, body: description, args };
}

const describeMethod = ({ name, syntax, description, args }: MetaMethod, owner: string): Description =>
	({ title: syntax || `${owner}.${name}(${args.map(arg => arg.name).join(', ')})`, body: description, args: args.filter(arg => arg.description) });

/** `set_text`는 속성 `text`를 바꾸는 함수다 */
function describeMember(script: string, owner: string, name: string, pos: number, scope: ScriptScope): Description | undefined {
	const path = owner === 'this' ? name : owner.startsWith('this.') ? `${owner.slice(5)}.${name}` : undefined;
	const component = path && scope.formXml ? extractFormMembers(scope.formXml).typeByPath.get(path) : undefined;
	if (component) { return { title: `${name} : ${component}`, body: '', args: [] }; }
	const found = owner === 'this' && findFunction(script, name, scope, true);
	if (found) { return describeFunction(found); }
	const object = objectOf(scope, typeOf(script, owner, pos, scope));
	const method = object?.methods.find(item => item.name === name);
	if (method) { return describeMethod(method, owner === 'nexacro' ? 'nexacro' : object!.shortName); }
	const property = object?.properties.find(item => item.name === name || 'set_' + item.name === name);
	return property && { title: `${object!.shortName}.${property.name}${property.edittype ? ' : ' + property.edittype : ''}`, body: property.description, args: [] };
}

/** 마우스를 올린 이름의 설명 */
export function scriptHover(script: string, pos: number, scope: ScriptScope): ScriptHelp | undefined {
	let from = pos, to = pos;
	while (from > 0 && letter.test(script[from - 1])) { from--; }
	while (to < script.length && letter.test(script[to])) { to++; }
	if (from === to || !isCode(script, Math.min(from + 1, to))) { return undefined; }
	const name = script.slice(from, to);
	let help: Description | undefined;
	if (script[from - 1] === '.') {
		const owner = memberBefore(script, from)?.owner;
		help = owner ? describeMember(script, owner, name, from, scope) : undefined;
	} else {
		const type = parameterType(script, name, from);
		const found = type ? undefined : findFunction(script, name, scope, false);
		help = type ? { title: `${name} : ${type}`, body: objectOf(scope, type)?.description ?? '', args: [] } : found && describeFunction(found);
	}
	return help && { from, to, ...help };
}

/** `open(strId,{objArgs}[,nLeft])`의 인자와 자리. 설명 목록의 순서는 이것과 다를 수 있다 */
function argumentsOf(label: string) {
	const start = label.indexOf('(') + 1;
	const close = label.indexOf(')', start);
	return [...label.slice(start, close < 0 ? undefined : close).matchAll(/[^,[\]{}\s][^,[\]{}]*/g)]
		.map(({ index, 0: text }) => ({ name: text.trim(), from: start + index, to: start + index + text.trimEnd().length }));
}

/** 커서가 든 괄호의 함수 모양과 지금 인자 */
export function scriptSignature(script: string, pos: number, scope: ScriptScope): SignatureInfo | undefined {
	let list: SyntaxNode | null = nodeAt(script, pos);
	while (list && list.name !== 'ArgList') { list = list.parent; }
	if (!list || list.from >= pos || (list.lastChild?.name === ')' && list.to <= pos)) { return undefined; }
	const callee = script.slice(0, list.from).trimEnd();
	const name = /[\p{L}\w$]+$/u.exec(callee)?.[0];
	if (!name) { return undefined; }
	const at = callee.length - name.length;
	const owner = memberBefore(script, at)?.owner;
	const member = script[at - 1] === '.';
	const fn = owner === 'this' || !member ? findFunction(script, name, scope, member)?.symbol : undefined;
	const doc = fn && parseJsDoc(fn.doc, fn.params);
	const object = !fn && owner ? objectOf(scope, typeOf(script, owner, at, scope)) : undefined;
	// 형식을 모르는 변수면 같은 이름의 SDK 함수를 보여 준다
	const method = fn ? undefined : object ? object.methods.find(item => item.name === name) : (member ? Object.values(scope.meta?.objects ?? {}).flatMap(object => object.methods).find(item => item.name === name) : undefined);
	if (!fn && !method) { return undefined; }

	const args = doc?.args ?? method?.args ?? [];
	const names = fn?.params ?? args.map(arg => arg.name);
	const label = method?.syntax || `${name}(${names.join(', ')})`;
	const fields = argumentsOf(label);
	const active = list.getChildren(',').filter(comma => comma.to <= pos).length;
	const params = fields.map(({ from, to }): [number, number] => [from, to]);
	const described = fn ? args[active] : args.find(arg => arg.name === fields[active]?.name);
	return { label, params, active, count: 1, index: 1, doc: doc?.description ?? method?.description, paramDoc: described?.description || undefined };
}
