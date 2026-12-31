import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { MetaEnumValue, MetaObject, SdkMetaIndex } from '../core/metainfoTypes';
import { stripBom } from '../core/xfdl';
import { mapLimit } from './mapLimit';
import { parseMetaInfoXml } from './parseMetaInfo';

export { parseMetaInfoXml } from './parseMetaInfo';

const CACHE_SCHEMA_VERSION = 4;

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

	const formats: Record<string, { composit?: boolean; delimiter?: string }> = {};
	for (const chunk of chunks) {
		if (!chunk) {
			continue;
		}
		for (const obj of chunk.objects) {
			const existing = objects[obj.id];
			objects[obj.id] = existing ? mergeDuplicateObject(existing, obj) : obj;
		}
		Object.assign(enums, chunk.enums);
		Object.assign(formats, chunk.enumFormats);
		Object.assign(units, chunk.units);
	}

	for (const object of Object.values(objects)) {
		for (const property of object.properties) {
			const format = property.enuminfo && formats[property.enuminfo];
			if (format) {
				property.composit ??= format.composit;
				property.delimiter ??= format.delimiter;
			}
		}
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
