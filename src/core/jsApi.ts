import { parseJsDoc } from './jsDoc';
import { available, type MetaArgument, type MetaObject, type SdkMetaIndex } from './metainfoTypes';
import type { IncludedScriptInfo } from './protocol';

/** One callable function in the JS API panel. */
export interface JsApiItem {
	/** Stable across screens, so it can be a favourite. */
	id: string;
	/** What stands in front of the name, for example `nexacro.` or `Grid.`. */
	scope: string;
	name: string;
	params: string;
	/** Text that is copied or inserted. */
	call: string;
	syntax: string;
	returnType: string;
	description: string;
	args: MetaArgument[];
	/** Definition in an included `.xjs` file. */
	location?: { specifier: string; line: number };
}

export interface JsApiGroup {
	key: string;
	label: string;
	/** Muted text after the label. */
	hint?: string;
	kind: 'file' | 'form' | 'nexacro' | 'component';
	items: JsApiItem[];
	/** An included file that was not found. */
	missing?: boolean;
}

/** A component type of the form and the path of one component of that type, for example `divSearch.form.edtName`. */
export interface UsedType {
	type: string;
	path: string;
}

const objectOf = (meta: SdkMetaIndex, type: string): MetaObject | undefined =>
	meta.objects[meta.byShortName[type] ?? 'nexacro.' + type] ?? meta.objects['nexacro.' + type];

function methodsOf(object: MetaObject | undefined, scope: string, target = scope): JsApiItem[] {
	// Methods without any help are internal to the SDK.
	const documented = object?.methods.filter(method => available(method) && (method.syntax || method.description)) ?? [];
	return documented.map(({ name, returnType, syntax, description, args }) => {
		const params = args.length ? args.map(arg => arg.name).join(', ') : /\(([^)]*)\)/.exec(syntax)?.[1].replace(/[[\]]/g, '').trim() ?? '';
		return { id: scope + name, scope, name, params, call: `${target}${name}(${params})`, syntax, returnType, description, args };
	});
}

export function jsApiGroups(includes: readonly IncludedScriptInfo[], meta: SdkMetaIndex | undefined, used: readonly UsedType[]): JsApiGroup[] {
	const files = includes.map(({ specifier, resolvedPath, symbols }): JsApiGroup => ({
		key: specifier, label: specifier.split(/::|\//).at(-1)!, hint: specifier.includes('::') ? specifier.split('::')[0] : undefined,
		kind: 'file', missing: !resolvedPath,
		items: symbols.map(({ name, params, doc, line, global }) => {
			const scope = global ? '' : 'this.';
			return {
				id: `${specifier}#${name}`, scope, name, params: params.join(', '), call: `${scope}${name}(${params.join(', ')})`,
				syntax: '', returnType: '', ...parseJsDoc(doc, params), location: { specifier, line },
			};
		}),
	}));
	if (!meta) {
		return files;
	}
	const groups: JsApiGroup[] = [
		{ key: 'this', label: 'this', hint: 'Form', kind: 'form', items: methodsOf(objectOf(meta, 'Form'), 'this.') },
		{ key: 'nexacro', label: 'nexacro', kind: 'nexacro', items: methodsOf(objectOf(meta, 'NexacroAPI'), 'nexacro.') },
		...used.map(({ type, path }): JsApiGroup => ({
			key: 'type:' + type, label: type, hint: path, kind: 'component', items: methodsOf(objectOf(meta, type), type + '.', `this.${path}.`),
		})),
	];
	return [...files, ...groups.filter(group => group.items.length)];
}

export const searchTerms = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Keeps the functions that contain every word in their full name, description or arguments. */
export function filterJsApi(groups: readonly JsApiGroup[], terms: readonly string[]): JsApiGroup[] {
	if (!terms.length) {
		return [...groups];
	}
	return groups.flatMap(group => {
		const items = group.items.filter(({ scope, name, params, description, args }) => {
			const text = [`${scope}${name}(${params})`, description, ...args.map(arg => `${arg.name} ${arg.type} ${arg.description}`)].join('\n').toLowerCase();
			return terms.every(term => text.includes(term));
		});
		return items.length ? [{ ...group, items }] : [];
	});
}

/** Second line of a row: the first line of the description, or the line or argument the search found. */
export function jsApiLine({ scope, name, params, description, args }: JsApiItem, terms: readonly string[]): { tag?: string; text: string } {
	const lines = description.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
	const text = lines[0] ?? '';
	const shown = `${scope}${name}(${params}) ${text}`.toLowerCase();
	const hidden = terms.filter(term => !shown.includes(term));
	const has = (value: string) => hidden.some(term => value.toLowerCase().includes(term));
	const line = hidden.length ? lines.find(has) : undefined;
	const arg = hidden.length && !line ? args.find(item => has(`${item.name} ${item.type} ${item.description}`)) : undefined;
	return arg ? { tag: arg.name, text: arg.description || arg.type } : { text: line ?? text };
}
