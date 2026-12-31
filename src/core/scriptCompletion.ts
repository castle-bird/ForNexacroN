import { isTag, type Element } from 'domhandler';
import { decodeAttribute, elementAt } from './designEdit';
import { parseJsDoc } from './jsDoc';
import { isRegisteredObject } from './metaLookup';
import { available, type MetaMethod, type MetaObject } from './metainfoTypes';
import type { ScriptSymbolInfo } from './protocol';
import { extractFormMembers, type FormMember } from './scriptMembers';
import { isCode, localFunctions, memberBefore, nodeAt, objectOf, typeOf, type ScriptScope } from './scriptScope';

/** 편집기에 매이지 않은 제안. CodeMirror의 Completion과 모양이 같다 */
export interface ScriptOption {
	label: string;
	type: 'function' | 'method' | 'property' | 'variable' | 'class' | 'enum';
	detail?: string;
	info?: string;
	boost?: number;
}
export interface ScriptCompletions { from: number; options: ScriptOption[]; validFor: RegExp }

/** `this.Grid00.set_formatid("`와 `this.Grid00.formatid = "`에서 Grid 경로와 입력 중인 ID */
const formatIdValue = /(?:^|[^.\w$])this((?:\.[A-Za-z_$][\w$]*)+)\.(?:set_formatid\s*\(|formatid\s*[=!]?={1,2})\s*(?:"([^"]*)|'([^']*))$/;
const word = /^[\p{L}\w$]*$/u;

const childrenOf = (element: Element | undefined, tag?: string) => element?.children.filter(isTag).filter(node => !tag || node.name === tag) ?? [];

/** Script에서 쓰는 경로(`Div00.form.Grid00`)로 찾은 Grid의 Format ID */
function gridFormatIds(xml: string, path: string[]): string[] {
	let owner = childrenOf(elementAt(xml, []), 'Form')[0] as Element | undefined;
	for (const [index, id] of path.entries()) {
		// 원문에서는 컨테이너가 곧 그 안의 form이다
		if (id === 'form' && index > 0 && owner?.name !== 'Tab') {
			continue;
		}
		const layouts = childrenOf(childrenOf(owner, 'Layouts')[0], 'Layout');
		const members = owner?.name === 'Tab' ? childrenOf(childrenOf(owner, 'Tabpages')[0], 'Tabpage')
			: childrenOf(layouts.find(layout => !layout.attribs.name) ?? layouts[0]);
		owner = members.find(node => decodeAttribute(node.attribs.id ?? '') === id);
	}
	return owner?.name === 'Grid' ? childrenOf(childrenOf(owner, 'Formats')[0], 'Format').map(format => decodeAttribute(format.attribs.id ?? '')).filter(Boolean) : [];
}

const memberOptions = (members: FormMember[] = []) =>
	members.map(({ id, tag, kind }): ScriptOption => ({ label: id, type: kind === 'object' ? 'variable' : 'property', detail: tag, boost: 20 }));

const functionOption = ({ name, params, doc }: ScriptSymbolInfo, detail: string, boost: number): ScriptOption =>
	({ label: name, type: 'function', detail, info: parseJsDoc(doc, params).description || undefined, boost });

const methodOption = (method: MetaMethod, owner: string): ScriptOption =>
	({ label: method.name, type: 'method', detail: method.returnType || owner, info: [method.syntax, method.description].filter(Boolean).join('\n') || undefined, boost: 0 });

export const classOption = (obj: MetaObject): ScriptOption => ({ label: obj.shortName, type: 'class', detail: obj.id, info: obj.description || undefined });

const objectOptions = (obj: MetaObject | undefined): ScriptOption[] => obj ? [
	...obj.properties.filter(p => !p.hidden && !p.unused).map((p): ScriptOption =>
		({ label: p.name, type: 'property', detail: p.edittype || obj.shortName, info: p.description || undefined, boost: 0 })),
	...obj.methods.filter(available).map(method => methodOption(method, obj.shortName)),
] : [];

function unique(options: ScriptOption[]): ScriptOption[] {
	const found = new Map<string, ScriptOption>();
	for (const option of options) {
		if (!found.has(option.label)) { found.set(option.label, option); }
	}
	return [...found.values()];
}

/** 커서 자리에 넣을 수 있는 이름. explicit은 Ctrl+Space로 직접 부른 경우 */
export function scriptCompletions(script: string, pos: number, scope: ScriptScope, explicit = false): ScriptCompletions | undefined {
	const result = (typed: string, options: ScriptOption[], validFor = word) =>
		options.length ? { from: pos - typed.length, options: unique(options), validFor } : undefined;
	const { meta, includes, formXml = '' } = scope;

	const format = formatIdValue.exec(script.slice(script.lastIndexOf('\n', pos - 1) + 1, pos));
	if (format) {
		const [, path, double, single] = format;
		return result(double ?? single, gridFormatIds(formXml, path.slice(1).split('.'))
			.map(label => ({ label, type: 'enum', detail: 'Format ID', boost: 25 })), /^[^"']*$/);
	}
	if (!isCode(script, pos)) { return undefined; }

	const member = memberBefore(script, pos);
	if (!member) {
		const typed = /[\p{L}_$][\p{L}\w$]*$/u.exec(script.slice(0, pos))?.[0] ?? '';
		// 숫자나 이름 뒤, 이름을 새로 짓는 자리에서는 띄우지 않는다
		if ((!explicit && typed.length < 2) || /[.\w$]/.test(script[pos - typed.length - 1] ?? '') || /Definition$/.test(nodeAt(script, pos).name)) { return undefined; }
		const globals = includes.flatMap(file => file.symbols.filter(symbol => symbol.global).map(symbol => functionOption(symbol, file.specifier, 5)));
		return globals.length ? result(typed, globals) : undefined;
	}

	const { owner, typed } = member;
	const type = typeOf(script, owner, pos, scope);
	const options: ScriptOption[] = [];
	if (owner === 'this' || owner.startsWith('this.')) {
		const members = extractFormMembers(formXml);
		const path = owner.slice(5);
		options.push(...memberOptions(owner === 'this' ? members.root : members.byScope.get(path)));
		if (owner === 'this') {
			options.push(...localFunctions(script).map(symbol => functionOption(symbol, `this (${symbol.params.join(', ')})`, 10)));
			for (const file of includes) {
				options.push(...file.symbols.filter(symbol => !symbol.global).map(symbol => functionOption(symbol, file.specifier, 5)));
			}
		} else if (members.typeByPath.has(path + '.form')) {
			options.push({ label: 'form', type: 'property', detail: 'Form', boost: 20 });
		}
	}
	options.push(...owner === 'nexacro' ? objectOf(scope, type)?.methods.filter(available).map(method => methodOption(method, 'nexacro')) ?? []
		: objectOptions(objectOf(scope, type)));
	if (owner === 'nexacro' && meta) {
		options.push(...Object.values(meta.objects).filter(obj => obj.shortName && obj.id.startsWith('nexacro.') && isRegisteredObject(obj)).map(classOption));
	}
	return result(typed, options);
}
