import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isTag, type ChildNode, type Element } from 'domhandler';
import { helpText } from '../core/helpText';
import type {
	MetaArgument,
	MetaEnumValue,
	MetaEvent,
	MetaMethod,
	MetaObject,
	MetaProperty,
	SdkMetaIndex,
} from '../core/metainfoTypes';
import { parseXmlDom, stripBom } from '../core/xfdl';

export interface ParsedInfoChunk {
	objects: MetaObject[];
	enums: Record<string, MetaEnumValue[]>;
	units: Record<string, string[]>;
}

const CACHE_SCHEMA_VERSION = 3;

/**
 * 단일 `.info` 평문 XML 파일을 파싱한다.
 * - `MethodInfo` / `EventHandlerInfo`의 인자 순서는 `<Syntax text="..."/>` 기준으로 정렬하고 `<Argument name>`으로 설명을 매핑한다.
 */
export function parseMetaInfoXml(xmlText: string): ParsedInfoChunk {
	const dom = parseXmlDom(stripBom(xmlText));
	const objects: MetaObject[] = [];
	const enums: Record<string, MetaEnumValue[]> = {};
	const units: Record<string, string[]> = {};

	const root = findFirstTag(dom, 'MetaInfo');
	if (!root) {
		return { objects, enums, units };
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

	return { objects, enums, units };
}

/**
 * SDK 경로(`nexacrolib`)에서 `Framework.json`과 `typedefinition.xml`의 `<Modules>`가 가리키는
 * `.info` 메타정보를 파싱·정규화해 단일 `SdkMetaIndex`를 반환한다. `cacheDir`가 주어지면 JSON 캐시를 재사용한다.
 */
export async function loadSdkMetaIndex(options: {
	sdkPath: string;
	language: 'KOR' | 'ENG' | 'JPN';
	moduleUrls?: readonly string[];
	cacheDir?: string;
}): Promise<{ index: SdkMetaIndex; fromCache: boolean }> {
	const nexacrolibDir = path.join(path.resolve(options.sdkPath), 'nexacrolib');
	const version = await readNexacrolibVersion(nexacrolibDir);
	const modules = options.moduleUrls && options.moduleUrls.length > 0
		? [...options.moduleUrls]
		: ['CompBase.json', 'ComComp.json', 'Grid.json'];

	const infoFiles = await collectInfoPaths(nexacrolibDir, options.language, modules);
	const fileFingerprints = await mapLimit(infoFiles, 32, async (filePath) => {
		try {
			const s = await stat(filePath);
			return `${filePath}:${s.size}:${Math.trunc(s.mtimeMs)}`;
		} catch {
			return `${filePath}:missing`;
		}
	});

	const cacheKey = createHash('sha256')
		.update(JSON.stringify({
			v: CACHE_SCHEMA_VERSION,
			sdk: nexacrolibDir.toLowerCase(),
			version,
			lang: options.language,
			modules,
			fingerprints: fileFingerprints,
		}))
		.digest('hex')
		.slice(0, 20);
	const cacheFile = options.cacheDir ? path.join(options.cacheDir, `meta-${cacheKey}.json`) : undefined;

	if (cacheFile) {
		try {
			const cached = JSON.parse(await readFile(cacheFile, 'utf8')) as SdkMetaIndex;
			if (cached && cached.sdkVersion === version && cached.objects) {
				return { index: cached, fromCache: true };
			}
		} catch {
			// 캐시 미스 또는 손상 시 재구축
		}
	}

	const objects: Record<string, MetaObject> = {};
	const enums: Record<string, MetaEnumValue[]> = {};
	const units: Record<string, string[]> = {};
	let hadReadError = false;

	// 동시 파일 읽기 32개 제한
	const chunks = await mapLimit(infoFiles, 32, async (filePath) => {
		try {
			const text = await readFile(filePath, 'utf8');
			return parseMetaInfoXml(text);
		} catch {
			hadReadError = true;
			return undefined;
		}
	});

	for (const chunk of chunks) {
		if (!chunk) {
			continue;
		}
		for (const obj of chunk.objects) {
			const existing = objects[obj.id];
			objects[obj.id] = existing ? mergeDuplicateObject(existing, obj) : obj;
		}
		Object.assign(enums, chunk.enums);
		Object.assign(units, chunk.units);
	}

	// 일부 컴포넌트(예: TextField의 padding)에서 누락된 부모 속성을 상속 체인에서 보정한다(unused 제외).
	applyInheritanceFallback(objects);

	const byShortName: Record<string, string> = {};
	for (const obj of Object.values(objects)) {
		if (obj.shortName && !byShortName[obj.shortName]) {
			byShortName[obj.shortName] = obj.id;
		}
	}

	const index: SdkMetaIndex = {
		sdkVersion: version,
		language: options.language,
		objects,
		byShortName,
		enums,
		units,
	};

	if (cacheFile && options.cacheDir && !hadReadError) {
		try {
			await mkdir(options.cacheDir, { recursive: true });
			await writeFile(cacheFile, JSON.stringify(index), 'utf8');
		} catch {
			// 캐시 쓰기 실패는 치명적이지 않음
		}
	}

	return { index, fromCache: false };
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

function mergeDuplicateObject(base: MetaObject, incoming: MetaObject): MetaObject {
	const propNames = new Set(base.properties.map(p => p.name));
	const properties = [...base.properties, ...incoming.properties.filter(p => !propNames.has(p.name))];
	const methodNames = new Set(base.methods.map(m => m.name));
	const methods = [...base.methods, ...incoming.methods.filter(m => !methodNames.has(m.name))];
	const eventNames = new Set(base.events.map(e => e.name));
	const events = [...base.events, ...incoming.events.filter(e => !eventNames.has(e.name))];
	return {
		...base,
		description: base.description || incoming.description,
		properties,
		methods,
		events,
	};
}

function applyInheritanceFallback(objects: Record<string, MetaObject>): void {
	for (const obj of Object.values(objects)) {
		if (!obj.inheritance) {
			continue;
		}
		const ownNames = new Set(obj.properties.map(p => p.name));
		const blockedUnused = new Set(obj.properties.filter(p => p.unused).map(p => p.name));
		let parentId = obj.inheritance;
		const visited = new Set<string>([obj.id]);
		while (parentId && !visited.has(parentId)) {
			visited.add(parentId);
			const parent = objects[parentId];
			if (!parent) {
				break;
			}
			for (const prop of parent.properties) {
				if (prop.unused) {
					blockedUnused.add(prop.name);
					continue;
				}
				if (!ownNames.has(prop.name) && !blockedUnused.has(prop.name)) {
					ownNames.add(prop.name);
					obj.properties.push(prop);
				}
			}
			parentId = parent.inheritance;
		}
	}
}

async function readNexacrolibVersion(nexacrolibDir: string): Promise<string> {
	try {
		const raw = stripBom(await readFile(path.join(nexacrolibDir, 'nexacrolib.json'), 'utf8'));
		const parsed = JSON.parse(raw) as { version?: string; 'Nexacro N'?: { version?: string } };
		const ver = parsed.version ?? parsed['Nexacro N']?.version;
		return ver?.trim() || 'unknown';
	} catch {
		return 'unknown';
	}
}

async function collectInfoPaths(nexacrolibDir: string, language: string, moduleUrls: readonly string[]): Promise<string[]> {
	const jsonManifests: string[] = [
		path.join(nexacrolibDir, 'framework', 'Framework.json'),
		...moduleUrls.map(url => path.join(nexacrolibDir, 'component', url)),
	];
	const files = new Set<string>();
	for (const manifestPath of jsonManifests) {
		try {
			const raw = stripBom(await readFile(manifestPath, 'utf8'));
			const parsed = JSON.parse(raw) as { objInfo?: string[] };
			const baseDir = path.dirname(manifestPath);
			for (const rel of parsed.objInfo ?? []) {
				const normalized = rel.replace(/(^|[/\\])metainfo[/\\]/i, `$1metainfo/${language}/`);
				const resolved = path.resolve(baseDir, normalized);
				files.add(resolved);
			}
		} catch {
			// 모듈 매니페스트 부재 시 무시
		}
	}
	return [...files];
}

async function mapLimit<T, R>(items: readonly T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
	const results = new Array<R>(items.length);
	let next = 0;
	const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (next < items.length) {
			const current = next++;
			results[current] = await worker(items[current]);
		}
	});
	await Promise.all(runners);
	return results;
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
	for (const child of parent.children) {
		if (isTag(child) && child.name === name) {
			return child;
		}
	}
	return undefined;
}
