import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { Tooltip } from '@codemirror/view';
import { analyzeFormCalls } from '../../core/calls';
import type { MetaObject, SdkMetaIndex } from '../../core/metainfoTypes';
import type { IncludedScriptInfo } from '../../core/protocol';
import { preprocessXscript } from '../../core/xscript';

/** Source 탭(`.xfdl` XML)용 SDK `.info` 기반 태그·속성·열거형 자동완성 */
export function createSourceCompletion(getMeta: () => SdkMetaIndex | undefined) {
	return (context: CompletionContext): CompletionResult | null => {
		const meta = getMeta();
		if (!meta) {
			return null;
		}
		const before = context.state.sliceDoc(Math.max(0, context.pos - 320), context.pos);
		if (isInsideXmlComment(before)) {
			return null;
		}

		// 1. 태그명 완성: `<` 또는 `<But`
		const tagMatch = before.match(/<([A-Za-z_][\w]*)?$/);
		if (tagMatch) {
			const typed = tagMatch[1] ?? '';
			const from = context.pos - typed.length;
			const options: Completion[] = Object.values(meta.objects)
				.filter(obj => obj.registration === 'allow' || obj.registration === 'system')
				.map(obj => ({
					label: obj.shortName,
					type: 'class',
					detail: obj.id,
					info: obj.description || undefined,
				}));
			return options.length > 0 ? { from, options, validFor: /^\w*$/ } : null;
		}

		// 2. 속성값 열거형 완성: `<Button textalign="ce`
		const valMatch = before.match(/<([A-Za-z_][\w]*)[^>]*\s([A-Za-z_][\w]*)=["']([^"']*)$/);
		if (valMatch) {
			const [, tagName, attrName, typed] = valMatch;
			const obj = resolveMetaObject(meta, tagName);
			const prop = obj?.properties.find(p => p.name === attrName);
			if (prop?.enuminfo && meta.enums[prop.enuminfo]) {
				const from = context.pos - typed.length;
				const options: Completion[] = meta.enums[prop.enuminfo].map(ev => ({
					label: ev.name,
					type: 'enum',
					info: ev.description || undefined,
				}));
				return { from, options, validFor: /^[^"']*$/ };
			}
			if (prop?.edittype === 'Boolean') {
				const from = context.pos - typed.length;
				return {
					from,
					options: [{ label: 'true', type: 'keyword' }, { label: 'false', type: 'keyword' }],
					validFor: /^[^"']*$/,
				};
			}
			return null;
		}

		// 3. 속성·이벤트명 완성: `<Button ` 또는 `<Button te`
		const attrMatch = before.match(/<([A-Za-z_][\w]*)(?:\s+[^>]*?)?\s+([A-Za-z_][\w]*)?$/);
		if (attrMatch) {
			const [, tagName, typed = ''] = attrMatch;
			const obj = resolveMetaObject(meta, tagName);
			if (!obj) {
				return null;
			}
			const from = context.pos - typed.length;
			const options: Completion[] = [
				...obj.properties
					.filter(p => !p.hidden && !p.unused)
					.map(p => ({
						label: p.name,
						type: 'property' as const,
						detail: p.edittype || p.group,
						info: p.description || undefined,
						apply: `${p.name}=""`,
					})),
				...obj.events.map(ev => ({
					label: ev.name,
					type: 'function' as const,
					detail: 'event',
					info: ev.description || ev.syntax || undefined,
					apply: `${ev.name}=""`,
				})),
			];
			return options.length > 0 ? { from, options, validFor: /^\w*$/ } : null;
		}

		return null;
	};
}

/** Script 탭(`xscript5.1`)용 `this.` · `nexacro.` · 함수 스코프 내 타입 파라미터(`e.`/`obj.`) 자동완성 */
export function createScriptCompletion(
	getMeta: () => SdkMetaIndex | undefined,
	getIncludes: () => readonly IncludedScriptInfo[],
) {
	return (context: CompletionContext): CompletionResult | null => {
		const line = context.state.doc.lineAt(context.pos);
		const lineBefore = context.state.sliceDoc(line.from, context.pos);

		// 앞에 `.`이 붙은 체인(`this.e.`)은 제외하고 독립 receiver만 매칭한다
		const memberMatch = lineBefore.match(/(?:^|[^.\w$])([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)?$/);
		if (!memberMatch) {
			return null;
		}
		const target = memberMatch[1];
		const typed = memberMatch[2] ?? '';
		const from = context.pos - typed.length;
		const meta = getMeta();
		const includes = getIncludes();

		if (target === 'this') {
			const options: Completion[] = [];
			const formObj = meta ? resolveMetaObject(meta, 'Form') : undefined;
			if (formObj) {
				for (const method of formObj.methods) {
					options.push({
						label: method.name,
						type: 'method',
						detail: method.returnType || 'Form',
						info: formatMethodDoc(method.syntax, method.description),
					});
				}
				for (const prop of formObj.properties) {
					if (!prop.hidden && !prop.unused) {
						options.push({
							label: prop.name,
							type: 'property',
							detail: prop.edittype || 'Form',
							info: prop.description || undefined,
						});
					}
				}
			}
			const fullDoc = context.state.doc.toString();
			const local = analyzeFormCalls(fullDoc);
			for (const sym of local.symbols) {
				options.push({
					label: sym.name,
					type: 'function',
					detail: `this (${sym.params.join(', ')})`,
					info: sym.doc || undefined,
				});
			}
			for (const inc of includes) {
				for (const sym of inc.symbols) {
					options.push({
						label: sym.name,
						type: 'function',
						detail: inc.specifier,
						info: sym.doc || undefined,
					});
				}
			}
			return options.length > 0 ? { from, options, validFor: /^\w*$/ } : null;
		}

		if (target === 'nexacro' && meta) {
			const options: Completion[] = [];
			const apiObj = meta.objects['nexacro.NexacroAPI'] ?? resolveMetaObject(meta, 'NexacroAPI');
			if (apiObj) {
				for (const method of apiObj.methods) {
					options.push({
						label: method.name,
						type: 'method',
						detail: method.returnType || 'nexacro',
						info: formatMethodDoc(method.syntax, method.description),
					});
				}
			}
			for (const obj of Object.values(meta.objects)) {
				if (obj.shortName && obj.id.startsWith('nexacro.') && (obj.registration === 'allow' || obj.registration === 'system')) {
					options.push({
						label: obj.shortName,
						type: 'class',
						detail: obj.id,
						info: obj.description || undefined,
					});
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
				const typeObj = resolveMetaObject(meta, matchedParam.typeName);
				if (typeObj) {
					const options: Completion[] = [
						...typeObj.properties
							.filter(p => !p.hidden && !p.unused)
							.map(p => ({
								label: p.name,
								type: 'property' as const,
								detail: p.edittype || typeObj.shortName,
								info: p.description || undefined,
							})),
						...typeObj.methods.map(m => ({
							label: m.name,
							type: 'method' as const,
							detail: m.returnType || typeObj.shortName,
							info: formatMethodDoc(m.syntax, m.description),
						})),
					];
					return options.length > 0 ? { from, options, validFor: /^\w*$/ } : null;
				}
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
): Tooltip | null {
	const relPos = pos - lineFrom;
	const wordRange = findWordAround(lineText, relPos);
	if (!wordRange) {
		return null;
	}
	const word = lineText.slice(wordRange.from, wordRange.to);
	const beforeDot = lineText.slice(Math.max(0, wordRange.from - 32), wordRange.from);
	const owner = beforeDot.match(/(?:^|[^.\w$])([A-Za-z_$][\w$]*)\.$/)?.[1];

	let title = '';
	let body = '';

	if (owner === 'nexacro' && meta) {
		const apiObj = meta.objects['nexacro.NexacroAPI'] ?? resolveMetaObject(meta, 'NexacroAPI');
		const m = apiObj?.methods.find(item => item.name === word);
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
			dom.className = 'fnx-tooltip';
			const head = document.createElement('div');
			head.className = 'fnx-tooltip-title';
			head.textContent = title;
			dom.appendChild(head);
			if (body) {
				const desc = document.createElement('div');
				desc.className = 'fnx-tooltip-desc';
				desc.textContent = body;
				dom.appendChild(desc);
			}
			return { dom };
		},
	};
}

function isInsideXmlComment(before: string): boolean {
	const openIdx = before.lastIndexOf('<!--');
	if (openIdx < 0) {
		return false;
	}
	const closeIdx = before.lastIndexOf('-->');
	return closeIdx < openIdx;
}

function resolveMetaObject(meta: SdkMetaIndex, nameOrId: string): MetaObject | undefined {
	const direct = meta.objects[nameOrId];
	if (direct) {
		return direct;
	}
	const mapped = meta.byShortName[nameOrId];
	if (mapped) {
		return meta.objects[mapped];
	}
	const short = nameOrId.replace(/^nexacro\./, '');
	const byShort = meta.byShortName[short];
	return byShort ? meta.objects[byShort] : undefined;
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
