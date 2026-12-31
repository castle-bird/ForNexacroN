import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { Tooltip } from '@codemirror/view';
import { isTag, type Element } from 'domhandler';
import { analyzeFormCalls } from '../../core/calls';
import { decodeAttribute, elementAt } from '../../core/designEdit';
import { available, type MetaMethod, type MetaObject, type SdkMetaIndex } from '../../core/metainfoTypes';
import type { IncludedScriptInfo } from '../../core/protocol';
import { extractFormMembers, type FormMember } from '../../core/scriptMembers';
import { preprocessXscript } from '../../core/xscript';
import { classOption, isRegisteredObject, resolveMetaObject } from './completionMeta';

export { createSourceCompletion } from './sourceCompletion';

const scriptMember = /(?:^|[^.\w$])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.([A-Za-z_$][\w$]*)?$/;
/** `this.Grid00.set_formatid("` and `this.Grid00.formatid = "`, with the path of the Grid and what is typed of the ID. */
const formatIdValue = /(?:^|[^.\w$])this((?:\.[A-Za-z_$][\w$]*)+)\.(?:set_formatid\s*\(|formatid\s*[=!]?={1,2})\s*(?:"([^"]*)|'([^']*))$/;

const childrenOf = (element: Element | undefined, tag?: string) => element?.children.filter(isTag).filter(node => !tag || node.name === tag) ?? [];

/** IDs of the formats of a Grid. The path is the one Script uses, such as `Div00.form.Grid00`. */
function gridFormatIds(xml: string, path: string[]): string[] {
	let owner = childrenOf(elementAt(xml, []), 'Form')[0] as Element | undefined;
	for (const [index, id] of path.entries()) {
		// The Form of a container is the container itself in the source.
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

function formMemberOptions(members: FormMember[] = []): Completion[] {
	return members.map(({ id, tag, kind }) => ({ label: id, type: kind === 'object' ? 'variable' : 'property', detail: tag, boost: 20 }));
}

const nexacroApi = (meta: SdkMetaIndex) => meta.objects['nexacro.NexacroAPI'] ?? resolveMetaObject(meta, 'NexacroAPI');

function methodOption(method: MetaMethod, owner: string): Completion {
	return {
		label: method.name, type: 'method', detail: method.returnType || owner,
		info: formatMethodDoc(method.syntax, method.description),
	};
}

function sdkMemberOptions(obj: MetaObject | undefined): Completion[] {
	if (!obj) {
		return [];
	}
	return [
		...obj.properties.filter(p => !p.hidden && !p.unused).map(p => ({
			label: p.name, type: 'property', detail: p.edittype || obj.shortName,
			info: p.description || undefined, boost: 0,
		})),
		...obj.methods.filter(available).map(m => ({ ...methodOption(m, obj.shortName), boost: 0 })),
	];
}

function uniqueLabels(options: Completion[]): Completion[] {
	const unique = new Map<string, Completion>();
	for (const option of options) {
		if (!unique.has(option.label)) {
			unique.set(option.label, option);
		}
	}
	return [...unique.values()];
}

/** Script 탭(`xscript5.1`)용 Form 멤버 · `nexacro.` · 함수 스코프 내 타입 파라미터 자동완성 */
export function createScriptCompletion(
	getMeta: () => SdkMetaIndex | undefined,
	getIncludes: () => readonly IncludedScriptInfo[],
	getFormXml: () => string | undefined,
) {
	return (context: CompletionContext): CompletionResult | null => {
		const line = context.state.doc.lineAt(context.pos);
		const lineBefore = context.state.sliceDoc(line.from, context.pos);

		const formatMatch = formatIdValue.exec(lineBefore);
		if (formatMatch) {
			const [, path, double, single] = formatMatch;
			const options = gridFormatIds(getFormXml() ?? '', path.slice(1).split('.')).map(label => ({ label, type: 'enum', detail: 'Format ID', boost: 25 }));
			return options.length ? { from: context.pos - (double ?? single).length, options: uniqueLabels(options), validFor: /^[^"']*$/ } : null;
		}
		const memberMatch = lineBefore.match(scriptMember);
		if (!memberMatch) {
			return null;
		}
		const target = memberMatch[1];
		const typed = memberMatch[2] ?? '';
		const from = context.pos - typed.length;
		const meta = getMeta();

		if (target === 'this' || target.startsWith('this.')) {
			const members = extractFormMembers(getFormXml() ?? '');
			const memberPath = target.slice(5);
			const options = formMemberOptions(target === 'this' ? members.root : members.byScope.get(memberPath));
			if (target === 'this') {
				const local = analyzeFormCalls(context.state.doc.toString());
				options.push(...local.symbols.map(sym => ({
					label: sym.name, type: 'function', detail: `this (${sym.params.join(', ')})`,
					info: sym.doc || undefined, boost: 10,
				})));
				for (const inc of getIncludes()) {
					options.push(...inc.symbols.map(sym => ({
						label: sym.name, type: 'function', detail: inc.specifier, info: sym.doc || undefined, boost: 5,
					})));
				}
			} else if (members.typeByPath.has(`${memberPath}.form`)) {
				options.push({ label: 'form', type: 'property', detail: 'Form', boost: 20 });
			}
			const typeName = target === 'this' ? 'Form' : members.typeByPath.get(memberPath);
			options.push(...sdkMemberOptions(meta && typeName ? resolveMetaObject(meta, typeName) : undefined));
			return options.length > 0 ? { from, options: uniqueLabels(options), validFor: /^[\w$]*$/ } : null;
		}

		if (target === 'nexacro' && meta) {
			const options = nexacroApi(meta)?.methods.filter(available).map(method => methodOption(method, 'nexacro')) ?? [];
			for (const obj of Object.values(meta.objects)) {
				if (obj.shortName && obj.id.startsWith('nexacro.') && isRegisteredObject(obj)) {
					options.push(classOption(obj));
				}
			}
			return options.length > 0 ? { from, options, validFor: /^\w*$/ } : null;
		}

		// 현재 커서가 속한 함수 스코프 내의 파라미터 타입 표기(`obj:nexacro.Button`, `e:nexacro.ClickEventInfo`)만 조회한다
		if (meta) {
			const pre = preprocessXscript(context.state.doc.toString());
			const matchedParam = pre.paramTypes
				.filter(pt => pt.name === target && context.pos >= pt.scopeFrom && context.pos <= pt.scopeTo)
				.sort((a, b) => (a.scopeTo - a.scopeFrom) - (b.scopeTo - b.scopeFrom))[0];
			if (matchedParam) {
				const options = sdkMemberOptions(resolveMetaObject(meta, matchedParam.typeName));
				return options.length > 0 ? { from, options, validFor: /^\w*$/ } : null;
			}
		}

		return null;
	};
}

/** Script 호버 툴팁: 현재 줄에서만 `this.fn`, `nexacro.fn`, 포함된 `.xjs` 함수 설명을 조회한다. */
export function resolveScriptHover(
	lineText: string,
	lineFrom: number,
	pos: number,
	meta: SdkMetaIndex | undefined,
	includes: readonly IncludedScriptInfo[],
	formXml?: string,
): Tooltip | null {
	const relPos = pos - lineFrom;
	const wordRange = findWordAround(lineText, relPos);
	if (!wordRange) {
		return null;
	}
	const word = lineText.slice(wordRange.from, wordRange.to);
	const beforeDot = lineText.slice(0, wordRange.from);
	const owner = beforeDot.endsWith('.') ? beforeDot.match(scriptMember)?.[1] : undefined;
	const path = owner === 'this' ? word : owner?.startsWith('this.') ? `${owner.slice(5)}.${word}` : undefined;
	const memberType = path && formXml ? extractFormMembers(formXml).typeByPath.get(path) : undefined;

	let title = '';
	let body = '';

	if (memberType) {
		title = `${word} : ${memberType}`;
	} else if (owner === 'nexacro' && meta) {
		const m = nexacroApi(meta)?.methods.find(item => item.name === word);
		if (m) {
			title = m.syntax || `nexacro.${m.name}()`;
			body = m.description;
		}
	} else if (owner === 'this') {
		const formObj = meta ? resolveMetaObject(meta, 'Form') : undefined;
		const m = formObj?.methods.find(item => item.name === word);
		if (m) {
			title = m.syntax || `Form.${m.name}()`;
			body = m.description;
		} else {
			for (const inc of includes) {
				const sym = inc.symbols.find(s => s.name === word);
				if (sym) {
					title = `${sym.name}(${sym.params.join(', ')}) — ${inc.specifier}`;
					body = sym.doc;
					break;
				}
			}
		}
	}

	if (!title) {
		return null;
	}
	return {
		pos: lineFrom + wordRange.from,
		end: lineFrom + wordRange.to,
		above: true,
		create() {
			const dom = document.createElement('div');
			dom.className = 'ws-hover';
			const head = document.createElement('div');
			head.className = 'ws-doc-sig';
			head.textContent = title;
			dom.appendChild(head);
			if (body) {
				const desc = document.createElement('div');
				desc.className = 'ws-doc-desc';
				desc.textContent = body;
				dom.appendChild(desc);
			}
			return { dom };
		},
	};
}

function formatMethodDoc(syntax: string, description: string): string | undefined {
	if (syntax && description) {
		return `${syntax}\n${description}`;
	}
	return syntax || description || undefined;
}

function findWordAround(text: string, pos: number): { from: number; to: number } | undefined {
	let from = pos;
	let to = pos;
	while (from > 0 && /[\w$]/.test(text[from - 1])) {
		from--;
	}
	while (to < text.length && /[\w$]/.test(text[to])) {
		to++;
	}
	return to > from ? { from, to } : undefined;
}
