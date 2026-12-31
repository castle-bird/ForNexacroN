import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { available, enumChoices, type SdkMetaIndex } from '../../core/metainfoTypes';
import { isRegisteredObject, resolveMetaObject } from '../../core/metaLookup';
import { classOption } from '../../core/scriptCompletion';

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
			const options = Object.values(meta.objects).filter(isRegisteredObject).map(classOption);
			return options.length > 0 ? { from, options, validFor: /^\w*$/ } : null;
		}

		// 2. 속성값 열거형 완성: `<Button textalign="ce`
		const valMatch = before.match(/<([A-Za-z_][\w]*)[^>]*\s([A-Za-z_][\w]*)=["']([^"']*)$/);
		if (valMatch) {
			const [, tagName, attrName, typed] = valMatch;
			const obj = resolveMetaObject(meta, tagName);
			const prop = obj?.properties.find(p => p.name === attrName);
			const from = context.pos - typed.length;
			const validFor = /^[^"']*$/;
			if (prop?.enuminfo) {
				const { prefix, choices } = enumChoices(prop, meta.enums, typed);
				if (!choices?.length) {
					return null;
				}
				const options: Completion[] = choices.map(ev => ({
					label: ev.name,
					type: 'enum',
					info: ev.description || undefined,
				}));
				return { from: from + prefix.length, options, validFor: /^[^\s,"']*$/ };
			}
			if (prop?.edittype === 'Boolean') {
				return {
					from,
					options: [{ label: 'true', type: 'keyword' }, { label: 'false', type: 'keyword' }],
					validFor,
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
				...obj.events.filter(available).map(ev => ({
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

function isInsideXmlComment(before: string): boolean {
	const openIdx = before.lastIndexOf('<!--');
	if (openIdx < 0) {
		return false;
	}
	const closeIdx = before.lastIndexOf('-->');
	return closeIdx < openIdx;
}
