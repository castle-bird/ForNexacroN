import { isTag, type ChildNode, type Element } from 'domhandler';
import { helpText } from '../core/helpText';
import type {
	MetaArgument,
	MetaEnumValue,
	MetaEvent,
	MetaMethod,
	MetaObject,
	MetaProperty,
} from '../core/metainfoTypes';
import { parseXmlDom, stripBom } from '../core/xfdl';

export interface ParsedInfoChunk {
	objects: MetaObject[];
	enumFormats: Record<string, Pick<MetaProperty, 'composit' | 'delimiter'>>;
	enums: Record<string, MetaEnumValue[]>;
	units: Record<string, string[]>;
}

/**
 * 단일 `.info` 평문 XML 파일을 파싱한다.
 * - `MethodInfo` / `EventHandlerInfo`의 인자 순서는 `<Syntax text="..."/>` 기준으로 정렬하고 `<Argument name>`으로 설명을 매핑한다.
 */
export function parseMetaInfoXml(xmlText: string): ParsedInfoChunk {
	const dom = parseXmlDom(stripBom(xmlText));
	const objects: MetaObject[] = [];
	const enumFormats: ParsedInfoChunk['enumFormats'] = {};
	const enums: Record<string, MetaEnumValue[]> = {};
	const units: Record<string, string[]> = {};

	const root = findFirstTag(dom, 'MetaInfo');
	if (!root) {
		return { objects, enums, units, enumFormats };
	}

	for (const child of root.children) {
		if (!isTag(child)) {
			continue;
		}
		if (child.name === 'Object' && child.attribs.id) {
			objects.push(parseObjectElement(child));
		} else if (child.name === 'EnumInfo' && child.attribs.id) {
			const values: MetaEnumValue[] = [];
			for (const item of child.children) {
				if (isTag(item) && item.name === 'Enum' && item.attribs.name) {
					values.push({
						name: item.attribs.name,
						description: helpText(item.attribs.description),
					});
				}
			}
			enums[child.attribs.id] = values;
			enumFormats[child.attribs.id] = { composit: child.attribs.composit === 'true', delimiter: child.attribs.delimiter || undefined };
		} else if (child.name === 'UnitInfo' && child.attribs.id) {
			const symbols: string[] = [];
			for (const item of child.children) {
				if (isTag(item) && item.name === 'Unit' && item.attribs.symbol) {
					symbols.push(item.attribs.symbol);
				}
			}
			units[child.attribs.id] = symbols;
		}
	}

	return { objects, enums, units, enumFormats };
}

function parseObjectElement(el: Element): MetaObject {
	const id = el.attribs.id;
	const info = findDirectChild(el, 'ObjectInfo');
	const shortName = info?.attribs.shorttypename || id.replace(/^nexacro\./, '');

	const properties: MetaProperty[] = [];
	const propSection = findDirectChild(el, 'PropertyInfo');
	if (propSection) {
		for (const p of propSection.children) {
			if (isTag(p) && p.name === 'Property' && p.attribs.name) {
				properties.push({
					name: p.attribs.name,
					group: p.attribs.group ?? '',
					edittype: p.attribs.edittype ?? '',
					defaultvalue: p.attribs.defaultvalue ?? '',
					enuminfo: p.attribs.enuminfo || undefined,
					enuminfo2: p.attribs.enuminfo2 || undefined,
					composit: p.attribs.composit ? p.attribs.composit === 'true' : undefined,
					delimiter: p.attribs.delimiter || undefined,
					unitinfo: p.attribs.unitinfo || undefined,
					readonly: p.attribs.readonly === 'true' || undefined,
					hidden: p.attribs.hidden === 'true' || undefined,
					deprecated: p.attribs.deprecated === 'true' || undefined,
					unused: p.attribs.unused === 'true' || undefined,
					bind: p.attribs.bind === 'true' || undefined,
					expr: p.attribs.expr === 'true' || undefined,
					description: helpText(p.attribs.description),
				});
			}
		}
	}

	const methods: MetaMethod[] = [];
	const methodSection = findDirectChild(el, 'MethodInfo');
	if (methodSection) {
		for (const m of methodSection.children) {
			if (isTag(m) && m.name === 'Method' && m.attribs.name) {
				methods.push(parseMethodElement(m));
			}
		}
	}

	const events: MetaEvent[] = [];
	const eventSection = findDirectChild(el, 'EventHandlerInfo');
	if (eventSection) {
		for (const ev of eventSection.children) {
			if (isTag(ev) && ev.name === 'EventHandler' && ev.attribs.name) {
				const syntaxEl = findDirectChild(ev, 'Syntax');
				const syntax = helpText(syntaxEl?.attribs.text);
				const eventInfoType = extractEventInfoType(syntax);
				events.push({
					name: ev.attribs.name,
					unused: ev.attribs.unused === 'true',
					deprecated: ev.attribs.deprecated === 'true',
					syntax,
					eventInfoType,
					description: helpText(ev.attribs.description),
				});
			}
		}
	}

	const statuses: string[] = [];
	const statusSection = findDirectChild(el, 'StatusInfo');
	if (statusSection) {
		for (const st of statusSection.children) {
			if (isTag(st) && st.name === 'Status' && st.attribs.name) {
				statuses.push(st.attribs.name);
			}
		}
	}

	const controls: Array<{ name: string; classname: string }> = [];
	const controlSection = findDirectChild(el, 'ControlInfo');
	if (controlSection) {
		for (const c of controlSection.children) {
			if (isTag(c) && c.name === 'Control' && c.attribs.name) {
				controls.push({ name: c.attribs.name, classname: c.attribs.classname ?? '' });
			}
		}
	}

	return {
		id,
		shortName,
		inheritance: info?.attribs.inheritance ?? '',
		registration: info?.attribs.registration ?? '',
		container: info?.attribs.container === 'true',
		defaultWidth: info?.attribs.defaultwidth ?? '',
		defaultHeight: info?.attribs.defaultheight ?? '',
		dblclickEvent: info?.attribs.dblclickevent ?? '',
		description: helpText(info?.attribs.description),
		properties,
		methods,
		events,
		statuses,
		controls,
	};
}

function parseMethodElement(m: Element): MetaMethod {
	const syntaxEl = findDirectChild(m, 'Syntax');
	const syntax = helpText(syntaxEl?.attribs.text);
	const returnEl = syntaxEl ? findDirectChild(syntaxEl, 'Return') : undefined;
	const argsEl = syntaxEl ? findDirectChild(syntaxEl, 'Arguments') : undefined;

	const rawArgs: MetaArgument[] = [];
	const byName = new Map<string, MetaArgument>();
	if (argsEl) {
		for (const arg of argsEl.children) {
			if (isTag(arg) && arg.name === 'Argument' && arg.attribs.name) {
				const item: MetaArgument = {
					name: arg.attribs.name,
					type: arg.attribs.type ?? '',
					description: helpText(arg.attribs.description),
				};
				rawArgs.push(item);
				byName.set(item.name, item);
			}
		}
	}

	// `<Syntax text="...">`의 실제 파라미터 순서로 정렬
	const orderedArgs = orderArgsBySyntax(syntax, rawArgs, byName);

	return {
		name: m.attribs.name,
		unused: m.attribs.unused === 'true',
		deprecated: m.attribs.deprecated === 'true',
		syntax,
		returnType: returnEl?.attribs.type ?? '',
		description: helpText(m.attribs.description),
		args: orderedArgs,
	};
}

function orderArgsBySyntax(
	syntax: string,
	rawArgs: readonly MetaArgument[],
	byName: Map<string, MetaArgument>,
): MetaArgument[] {
	const paren = syntax.match(/\(([^)]*)\)/);
	if (!paren || !paren[1].trim()) {
		return [...rawArgs];
	}
	const seen = new Set<string>();
	const ordered: MetaArgument[] = [];
	const paramTokens = paren[1].replace(/[[\]]/g, '').split(',');
	for (const token of paramTokens) {
		const cleaned = token.trim().split(/[:=\s]/)[0]?.trim();
		if (!cleaned || seen.has(cleaned)) {
			continue;
		}
		const found = byName.get(cleaned);
		if (found) {
			seen.add(cleaned);
			ordered.push(found);
		}
	}
	for (const arg of rawArgs) {
		if (!seen.has(arg.name)) {
			ordered.push(arg);
		}
	}
	return ordered;
}

function extractEventInfoType(syntax: string): string {
	const match = syntax.match(/,\s*\w+\s*:\s*(nexacro\.\w+EventInfo)/);
	return match?.[1] ?? '';
}

function findFirstTag(nodes: readonly ChildNode[], name: string): Element | undefined {
	for (const node of nodes) {
		if (isTag(node) && node.name === name) {
			return node;
		}
	}
	return undefined;
}

function findDirectChild(parent: Element, name: string): Element | undefined {
	return findFirstTag(parent.children, name);
}
