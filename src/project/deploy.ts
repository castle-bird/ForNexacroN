import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { DiscoveredSdk } from './discover';
import { copyTree, scanTree } from './fileTree';
import { runDeployCommand, type NexacroProject } from './xprj';

const incrementalExtensions = new Set(['.xfdl', '.xjs', '.xcss']);
const excluded = /^(?:\.|node_modules$|outputs?$|dist$)|\.(?:geninfo|har|p12|jks|pem|key)$/i;
const skipOutput = (name: string) => excluded.test(name);
export const skipSource = (name: string) => excluded.test(name) || name.toLowerCase() === 'nexacrolib';
/** More files than this build faster as a whole, and Windows limits the length of a command. */
const maxIncremental = 50;

export function relativeInside(root: string, file: string): string | undefined {
	const relative = path.relative(root, file);
	return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
		? relative : undefined;
}

export interface DeployDiagnostic {
	file: string;
	line?: number;
	message: string;
}

export class DeployError extends Error {
	constructor(message: string, readonly diagnostics: DeployDiagnostic[] = []) {
		super(message);
	}
}

export interface BuildOptions {
	/** Browsers that get their own theme CSS. QuickView only needs Chrome. */
	browsers?: readonly string[];
	/** The tool generates ES2015 on its own. */
	es5?: boolean;
	/**
	 * The tool counts an `.xjs` with a syntax error as a success and writes it without its script.
	 * Output that leaves this folder must not contain such a file.
	 */
	rejectScriptErrors?: boolean;
	/**
	 * Compares the project with the copy of the last successful build instead of trusting `changes`.
	 * Nothing runs when both are equal.
	 */
	detectChanges?: boolean;
}

/** What the last successful build contained: file → stamp on disk, or the unsaved text */
interface Snapshot {
	signature: string;
	files: Map<string, string>;
}

export class ProjectBuild {
	private cache?: string;
	private snapshot?: Snapshot;
	/** Modification time in seconds given to the files of the latest build */
	private clock = 0;
	private tail = Promise.resolve();
	private published?: string;
	private closed = false;

	constructor(private readonly storage: string, private readonly run = runDeployCommand) {}

	build(project: NexacroProject, executable: string, sdk: DiscoveredSdk, changes?: readonly string[], drafts = new Map<string, string>(), options: BuildOptions = {}): Promise<string> {
		const task = this.tail.then(() => this.generate(project, executable, sdk, changes, drafts, options));
		this.tail = task.then(() => undefined, () => undefined);
		return task;
	}

	private async generate(project: NexacroProject, executable: string, sdk: DiscoveredSdk, changes: readonly string[] | undefined, drafts: ReadonlyMap<string, string>, options: BuildOptions): Promise<string> {
		if (this.closed) {
			throw new DeployError('빌드 세션이 종료되었습니다.');
		}
		const root = await realpath(project.rootDir);
		const references = [
			project.environmentFile, project.typeDefinitionFile, project.appVariablesFile,
			...project.adls.map(adl => adl.url),
			...[...project.services.values()].flatMap(service => service.resolvedDir ? [service.resolvedDir] : []),
		];
		for (const reference of references) {
			const target = path.resolve(project.rootDir, reference);
			const resolved = await realpath(target).catch(() => undefined);
			if ((target !== project.rootDir && !relativeInside(project.rootDir, target))
				|| (resolved && resolved !== root && !relativeInside(root, resolved))) {
				throw new DeployError('프로젝트 폴더 밖을 참조하는 리소스는 격리 빌드에서 지원하지 않습니다.');
			}
		}

		if (!this.cache) {
			await mkdir(this.storage, { recursive: true });
			this.cache = await mkdtemp(path.join(this.storage, 'deploy-'));
		}
		const source = path.join(this.cache, 'source');
		const output = path.join(this.cache, 'output');
		const log = path.join(this.cache, 'deploy.log');
		const browsers = (options.browsers ?? ['Chrome']).join(',');
		const signature = JSON.stringify([project.xprjPath, executable, sdk.sdkPath, sdk.version, browsers, options.es5 ?? false,
			options.detectChanges && await toolStamp(executable, sdk)]);
		// Taken before copying: a file that changes meanwhile differs again in the next build.
		const current: Snapshot = { signature, files: options.detectChanges ? await scanTree(project.rootDir, skipSource) : new Map() };
		const drafted = new Map<string, string>();
		for (const [file, text] of drafts) {
			const relative = relativeInside(project.rootDir, file);
			if (!relative || !/\.xfdl$/i.test(relative) || !relativeInside(root, await realpath(file))) {
				throw new DeployError('프로젝트 내부의 화면만 미리 볼 수 있습니다.');
			}
			// The editor may spell the path in another case than the disk.
			const key = [...current.files.keys()].find(name => name.toLowerCase() === relative.toLowerCase()) ?? relative;
			drafted.set(key, text);
			current.files.set(key, 'draft:' + text);
		}
		const previousBuild = this.snapshot?.signature === signature ? this.snapshot : undefined;
		const files = options.detectChanges
			? changedFiles(previousBuild?.files, current.files)
			: (changes ?? []).map(file => relativeInside(project.rootDir, file) ?? '');
		if (options.detectChanges && files?.length === 0 && this.published
			&& await hasFiles(this.published, requiredFiles(project))) {
			return this.published;
		}
		// Built alone, a theme loses its reset rules and image list.
		const themeDir = project.services.get('theme')?.resolvedDir ?? path.join(project.rootDir, '_resource_', '_theme_');
		const incremental = previousBuild && files?.length
			&& !files.some(file => relativeInside(themeDir, path.join(project.rootDir, file)))
			&& files.every(file => file && !file.includes("'") && incrementalExtensions.has(path.extname(file).toLowerCase()))
			// A form outside the form services has no output of its own.
			&& (options.detectChanges ? files.length <= maxIncremental && await hasFiles(output, formOutputs(files)) : !drafted.size)
			? files : undefined;

		// Until this build succeeds, the copy matches no known state and the next build starts over.
		this.snapshot = undefined;
		if (!incremental) {
			await rm(source, { recursive: true, force: true });
			await rm(output, { recursive: true, force: true });
			await copyTree(project.rootDir, source, skipSource);
			await mkdir(output);
		}
		// The tool skips a file whose modification time is in the same second as in its last build.
		this.clock = Math.max(this.clock + 1, Math.ceil(Date.now() / 1000));
		for (const file of incremental ?? drafted.keys()) {
			const input = path.join(project.rootDir, file);
			if (!relativeInside(root, await realpath(input)) || !(await lstat(input)).isFile()) {
				throw new DeployError('변경된 파일이 프로젝트 폴더 밖을 참조합니다.');
			}
			const destination = path.join(source, file);
			await mkdir(path.dirname(destination), { recursive: true });
			await rm(destination, { force: true });
			await writeFile(destination, drafted.get(file) ?? await readFile(input));
			await utimes(destination, this.clock, this.clock);
		}

		const args = [
			'-P', path.join(source, path.basename(project.xprjPath)), '-O', output,
			'-B', sdk.nexacrolibPath, '-GENERATERULE', sdk.generatePath, '-BROWSER', browsers, '-L', log,
			...(options.es5 ? ['-JSVERSION', 'ECMAScript 5'] : []),
		];
		if (incremental) {
			args.push('-FILE', incremental.map(file => "'" + path.join(source, file) + "'").join(','));
		}
		await rm(log, { force: true });
		const result = await this.run(executable, args, source);
		const logText = await readFile(log, 'utf16le').catch(() => '');
		const summary = /Success\s+\d+,\s*Fail\s+(\d+)/i.exec(logText || result.stdout);
		const problems = parseDiagnostics(logText || result.stdout, source, project);
		if (result.exitCode || !summary || Number(summary[1])
			|| (options.rejectScriptErrors && problems.some(problem => /\.(?:xjs|xfdl)$/i.test(problem.file)))) {
			throw new DeployError('Nexacro 컴파일에 실패했습니다. 문제 탭에서 확인해 주세요.',
				problems.length ? problems : [{ file: project.xprjPath, message: 'Nexacro 빌드에서 오류가 보고되었습니다.' }]);
		}
		if (!await hasFiles(output, [...requiredFiles(project), ...formOutputs(incremental ?? [])])) {
			throw new DeployError('QuickView 실행에 필요한 빌드 파일이 생성되지 않았습니다.');
		}
		const published = await mkdtemp(path.join(this.cache, 'publish-'));
		try {
			await copyTree(output, published, skipOutput);
		} catch (error) {
			await rm(published, { recursive: true, force: true });
			throw error;
		}
		const previous = this.published;
		this.published = published;
		// Without a scan nothing would notice that a draft was discarded.
		this.snapshot = drafted.size && !options.detectChanges ? undefined : current;
		if (previous) {
			// Keep the old tree available while the caller switches the server to this snapshot.
			setTimeout(() => void rm(previous, { recursive: true, force: true }).catch(() => undefined), 5000).unref();
		}
		return published;
	}

	async dispose(): Promise<void> {
		this.closed = true;
		await this.tail;
		if (this.cache) {
			await rm(this.cache, { recursive: true, force: true });
		}
	}
}

/** Files whose content differs, or undefined when a file appeared or disappeared. */
function changedFiles(previous: ReadonlyMap<string, string> | undefined, current: ReadonlyMap<string, string>): string[] | undefined {
	if (previous?.size !== current.size || [...current.keys()].some(file => !previous.has(file))) {
		return undefined;
	}
	return [...current].filter(([file, stamp]) => previous.get(file) !== stamp).map(([file]) => file);
}

/** Changes when the tool or the SDK is patched in place, even under the same version. */
async function toolStamp(executable: string, sdk: DiscoveredSdk): Promise<string> {
	const [tool, ...trees] = await Promise.all([stat(executable), scanTree(sdk.nexacrolibPath), scanTree(sdk.generatePath)]);
	const hash = createHash('sha256').update(`${tool.size}:${tool.mtimeMs}`);
	for (const tree of trees) {
		hash.update(JSON.stringify([...tree].sort(([a], [b]) => a < b ? -1 : 1)));
	}
	return hash.digest('hex');
}

function requiredFiles(project: NexacroProject): string[] {
	return ['quickview.html', 'nexacrolib/framework/Framework.js', project.environmentFile + '.js',
		...project.adls.map(adl => adl.url + '.quickview.js')];
}

function formOutputs(files: readonly string[]): string[] {
	return files.filter(file => /\.xfdl$/i.test(file)).map(file => file + '.js');
}

async function hasFiles(dir: string, files: readonly string[]): Promise<boolean> {
	const found = await Promise.all(files.map(file => stat(path.join(dir, file)).then(info => info.isFile(), () => false)));
	return found.every(Boolean);
}

function parseDiagnostics(log: string, source: string, project: NexacroProject): DeployDiagnostic[] {
	const diagnostics: DeployDiagnostic[] = [];
	for (const match of log.matchAll(/([^="\r\n:]+?)\s*:\s*((?:[A-Z]:[\\/]|\/)[^"<>\r\n]*?\.(?:xfdl|xjs|xcss|xadl|xml))\s*\[Line\s*:\s*(\d+)\]/gi)) {
		const relative = relativeInside(source, match[2]);
		if (relative) {
			const message = match[1].trim();
			diagnostics.push({ file: path.join(project.rootDir, relative), line: Number(match[3]), message: message || 'Nexacro 컴파일 오류' });
		}
	}
	return diagnostics;
}
