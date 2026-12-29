import { execFile } from 'node:child_process';
import { readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { isTag, type ChildNode, type Element } from 'domhandler';
import type { DatasetSummary } from '../core/protocol';
import { parseXmlDom, stripBom } from '../core/xfdl';

export interface ProjectRootInfo {
	rootDir: string;
	xprjPath: string;
}

interface ServiceDef {
	prefixId: string;
	type: string;
	url: string;
	includeSubdir: boolean;
	/** 로컬 서비스일 때 해석된 절대 루트 디렉토리 (원격 http/https는 undefined) */
	resolvedDir?: string;
}

interface AppVariableSummary {
	datasets: DatasetSummary[];
	variables: string[];
	dataObjects: string[];
}

interface AdlInfo {
	url: string;
	id: string;
	screenId: string;
	formUrls: string[];
	/** `<Style url="xcssrc::app.xcss"/>` files that the runtime adds to the theme. */
	styles: string[];
}

export interface NexacroProject {
	name: string;
	rootDir: string;
	xprjPath: string;
	sdkVersion: string;
	environmentFile: string;
	typeDefinitionFile: string;
	appVariablesFile: string;
	themeId: string;
	screenIds: string[];
	modules: string[];
	registeredComponents: Array<{ id: string; classname: string }>;
	services: Map<string, ServiceDef>;
	appVariables: AppVariableSummary;
	adls: AdlInfo[];
}

/** 주어진 파일 경로에서 상위로 올라가며 가장 가까운 폴더의 `.xprj` 목록을 모두 찾는다(멀티 `.xprj` 지원). */
export async function findProjectRoots(filePath: string): Promise<ProjectRootInfo[]> {
	let dir = path.dirname(path.resolve(filePath));
	while (true) {
		const entries = await readdir(dir, { withFileTypes: true }).catch(() => undefined);
		const xprjs = entries
			?.filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.xprj'))
			.map(entry => ({ rootDir: dir, xprjPath: path.join(dir, entry.name) }))
			.sort((a, b) => a.xprjPath.localeCompare(b.xprjPath));
		if (xprjs && xprjs.length > 0) {
			return xprjs;
		}
		const parent = path.dirname(dir);
		if (parent === dir) {
			return [];
		}
		dir = parent;
	}
}

/** 주어진 파일 경로에서 상위로 올라가며 가장 가까운 `.xprj` 프로젝트 루트를 찾는다. */
export async function findProjectRoot(filePath: string): Promise<ProjectRootInfo | undefined> {
	const roots = await findProjectRoots(filePath);
	return roots[0];
}

/** `.xprj`와 연결된 `environment.xml`, `typedefinition.xml`, `appvariables.xml`, `*.xadl`을 읽어 프로젝트 모델을 구성한다. */
export async function loadNexacroProject(xprjPath: string): Promise<NexacroProject> {
	const absXprj = path.resolve(xprjPath);
	const rootDir = path.dirname(absXprj);
	const name = path.basename(absXprj, path.extname(absXprj));

	const xprjText = stripBom(await readFile(absXprj, 'utf8'));
	const xprjDom = parseXmlDom(xprjText);
	const projectEl = findFirstTag(xprjDom, 'Project');
	const sdkVersion = projectEl?.attribs.sdkversion?.trim() || projectEl?.attribs.nexacrosdk?.trim() || '';
	const environmentFile = findFirstTag(xprjDom, 'EnvironmentDefinition')?.attribs.url || 'environment.xml';
	const typeDefinitionFile = findFirstTag(xprjDom, 'TypeDefinition')?.attribs.url || 'typedefinition.xml';
	const appVariablesFile = findFirstTag(xprjDom, 'AppVariables')?.attribs.url || 'appvariables.xml';
	const appInfoUrls = findAllTags(xprjDom, 'AppInfo')
		.map(el => el.attribs.url)
		.filter((u): u is string => Boolean(u));

	// environment.xml
	let themeId = '';
	const screenIds: string[] = [];
	const envText = await readTextOptional(path.resolve(rootDir, environmentFile));
	if (envText) {
		const envDom = parseXmlDom(envText);
		themeId = findFirstTag(envDom, 'Environment')?.attribs.themeid || '';
		for (const scr of findAllTags(envDom, 'Screen')) {
			if (scr.attribs.id) {
				screenIds.push(scr.attribs.id);
			}
		}
	}

	// typedefinition.xml
	const modules: string[] = [];
	const registeredComponents: Array<{ id: string; classname: string }> = [];
	const services = new Map<string, ServiceDef>();
	const tdText = await readTextOptional(path.resolve(rootDir, typeDefinitionFile));
	if (tdText) {
		const tdDom = parseXmlDom(tdText);
		for (const mod of findAllTags(tdDom, 'Module')) {
			if (mod.attribs.url) {
				modules.push(mod.attribs.url);
			}
		}
		for (const comp of findAllTags(tdDom, 'Component')) {
			if (comp.attribs.id && comp.attribs.classname) {
				registeredComponents.push({ id: comp.attribs.id, classname: comp.attribs.classname });
			}
		}
		for (const svc of findAllTags(tdDom, 'Service')) {
			const prefixId = svc.attribs.prefixid;
			const url = svc.attribs.url ?? '';
			if (!prefixId) {
				continue;
			}
			const isRemote = /^https?:\/\//i.test(url);
			const resolvedDir = isRemote ? undefined : path.resolve(rootDir, url);
			services.set(prefixId, {
				prefixId,
				type: svc.attribs.type ?? '',
				url,
				includeSubdir: svc.attribs.include_subdir === 'true',
				resolvedDir,
			});
		}
	}

	// appvariables.xml (전역 Dataset/Variable/DataObject)
	const appVariables: AppVariableSummary = { datasets: [], variables: [], dataObjects: [] };
	const avText = await readTextOptional(path.resolve(rootDir, appVariablesFile));
	if (avText) {
		const avDom = parseXmlDom(avText);
		for (const ds of findAllTags(avDom, 'Dataset')) {
			if (ds.attribs.id) {
				const columns = [...findAllTags([ds], 'Column'), ...findAllTags([ds], 'ConstColumn')]
					.map(column => column.attribs.id).filter(Boolean);
				appVariables.datasets.push({ id: ds.attribs.id, columns });
			}
		}
		for (const v of findAllTags(avDom, 'Variable')) {
			if (v.attribs.id) {
				appVariables.variables.push(v.attribs.id);
			}
		}
		for (const dobj of findAllTags(avDom, 'DataObject')) {
			if (dobj.attribs.id) {
				appVariables.dataObjects.push(dobj.attribs.id);
			}
		}
	}

	// *.xadl
	const adls: AdlInfo[] = [];
	for (const url of appInfoUrls) {
		const adlText = await readTextOptional(path.resolve(rootDir, url));
		if (!adlText) {
			continue;
		}
		const adlDom = parseXmlDom(adlText);
		const appEl = findFirstTag(adlDom, 'Application');
		const formUrls = findAllTags(adlDom, 'ChildFrame')
			.map(el => el.attribs.formurl)
			.filter((f): f is string => Boolean(f));
		adls.push({
			url,
			id: appEl?.attribs.id ?? path.basename(url, path.extname(url)),
			screenId: appEl?.attribs.screenid ?? '',
			formUrls,
			styles: findAllTags(adlDom, 'Style').map(el => el.attribs.url).filter(Boolean),
		});
	}

	return {
		name,
		rootDir,
		xprjPath: absXprj,
		sdkVersion,
		environmentFile,
		typeDefinitionFile,
		appVariablesFile,
		themeId,
		screenIds,
		modules,
		registeredComponents,
		services,
		appVariables,
		adls,
	};
}

/** The application QuickView runs, which also decides the extra style files. */
export function mainAdl(project: NexacroProject): AdlInfo | undefined {
	return project.adls.find(adl => adl.screenId) ?? project.adls[0];
}

/** Style sources in the order the runtime applies them. */
export function styleUris(project: NexacroProject): string[] {
	const theme = /^theme::[\w-]+$/.test(project.themeId) ? [project.themeId + '/theme.xcss'] : [];
	return [...theme, ...mainAdl(project)?.styles ?? []];
}

/**
 * `Prefix::relative/path` 형식의 Nexacro 서비스 URI를 로컬 파일 경로로 해석한다(동기 문자열 경계 + `include_subdir` 검사).
 * 실제 파일을 읽거나 열기 전에는 심볼릭 링크·정션 탈출을 막는 `resolveServiceUriSafe`를 사용한다.
 */
export function resolveServiceUri(project: NexacroProject, uri: string): string | undefined {
	const sep = uri.indexOf('::');
	if (sep <= 0) {
		return undefined;
	}
	const prefix = uri.slice(0, sep);
	const relRaw = uri.slice(sep + 2).replace(/^[\\/]+/, '');
	if (!relRaw) {
		return undefined;
	}
	const svc = project.services.get(prefix);
	if (!svc?.resolvedDir) {
		return undefined;
	}
	const target = path.resolve(svc.resolvedDir, relRaw);
	if (!isWithinDir(svc.resolvedDir, target)) {
		return undefined;
	}
	const rel = path.relative(svc.resolvedDir, target).replaceAll(path.sep, '/');
	if (!svc.includeSubdir && rel.includes('/')) {
		return undefined;
	}
	return target;
}

/**
 * `resolveServiceUri`에 더해 선언된 `<Service>` 루트와 대상 파일 모두의 `realpath`를 검증해
 * 심볼릭 링크·정션을 통한 루트 이탈을 차단한다. 대상이 존재하지 않으면 `undefined`를 반환한다.
 */
export async function resolveServiceUriSafe(project: NexacroProject, uri: string): Promise<string | undefined> {
	const candidate = resolveServiceUri(project, uri);
	if (!candidate) {
		return undefined;
	}
	const sep = uri.indexOf('::');
	const svc = project.services.get(uri.slice(0, sep));
	if (!svc?.resolvedDir) {
		return undefined;
	}
	try {
		const [realRoot, realTarget] = await Promise.all([
			realpath(svc.resolvedDir),
			realpath(candidate),
		]);
		if (!isWithinDir(realRoot, realTarget)) {
			return undefined;
		}
		const rel = path.relative(realRoot, realTarget).replaceAll(path.sep, '/');
		if (!svc.includeSubdir && rel.includes('/')) {
			return undefined;
		}
		return realTarget;
	} catch {
		return undefined;
	}
}

/** 로컬 파일 경로를 가장 일치하는 `Prefix::relative/path` 서비스 URI로 역변환한다. */
export function reverseServiceUri(project: NexacroProject, fsPath: string): string | undefined {
	const target = path.resolve(fsPath);
	let best: { uri: string; dirLen: number } | undefined;
	for (const svc of project.services.values()) {
		if (!svc.resolvedDir || !isWithinDir(svc.resolvedDir, target)) {
			continue;
		}
		const rel = path.relative(svc.resolvedDir, target).replaceAll(path.sep, '/');
		if (!rel || rel === '..' || rel.startsWith('../')) {
			continue;
		}
		if (!svc.includeSubdir && rel.includes('/')) {
			continue;
		}
		if (!best || svc.resolvedDir.length > best.dirLen) {
			best = { uri: `${svc.prefixId}::${rel}`, dirLen: svc.resolvedDir.length };
		}
	}
	return best?.uri;
}

export interface DeployRunResult {
	exitCode: number;
	stdout: string;
	stderr: string;
}

/** `nexacrodeploy.exe` 또는 테스트용 스텁 프로세스를 실행한다. */
export function runDeployCommand(executable: string, args: readonly string[], cwd?: string): Promise<DeployRunResult> {
	return new Promise((resolve, reject) => {
		execFile(executable, [...args], { cwd, windowsHide: true, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
			if (error && typeof error.code !== 'number') {
				reject(error);
				return;
			}
			resolve({
				exitCode: typeof error?.code === 'number' ? error.code : 0,
				stdout,
				stderr,
			});
		});
	});
}

export function isWithinDir(baseDir: string, target: string): boolean {
	const rel = path.relative(path.resolve(baseDir), path.resolve(target));
	return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

async function readTextOptional(filePath: string): Promise<string | undefined> {
	try {
		return stripBom(await readFile(filePath, 'utf8'));
	} catch {
		return undefined;
	}
}

function findFirstTag(nodes: readonly ChildNode[], name: string): Element | undefined {
	for (const node of nodes) {
		if (!isTag(node)) {
			continue;
		}
		if (node.name === name) {
			return node;
		}
		const nested = findFirstTag(node.children, name);
		if (nested) {
			return nested;
		}
	}
	return undefined;
}

function findAllTags(nodes: readonly ChildNode[], name: string, out: Element[] = []): Element[] {
	for (const node of nodes) {
		if (!isTag(node)) {
			continue;
		}
		if (node.name === name) {
			out.push(node);
		}
		findAllTags(node.children, name, out);
	}
	return out;
}
