import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { DiscoveredSdk } from './discover';
import { runDeployCommand, type NexacroProject } from './xprj';

const incrementalExtensions = new Set(['.xfdl', '.xjs', '.xcss']);
const excluded = /^(?:\.|node_modules$|outputs?$|dist$)|\.(?:geninfo|har|p12|jks|pem|key)$/i;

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
}

export class ProjectBuild {
	private cache?: string;
	private signature?: string;
	private tail = Promise.resolve();
	private published?: string;
	private closed = false;

	constructor(private readonly storage: string) {}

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
		const signature = JSON.stringify([project.xprjPath, executable, sdk.sdkPath, sdk.version, browsers, options.es5 ?? false]);
		const files = (changes ?? []).map(file => relativeInside(project.rootDir, file) ?? '');
		const incremental = !drafts.size && this.signature === signature && files.length > 0
			&& files.every(file => file && !file.includes("'") && incrementalExtensions.has(path.extname(file).toLowerCase()));

		this.signature = undefined;
		if (!incremental) {
			await rm(source, { recursive: true, force: true });
			await rm(output, { recursive: true, force: true });
			await this.copyTree(project.rootDir, source, drafts);
			for (const [file, text] of drafts) {
				const relative = relativeInside(project.rootDir, file);
				if (!relative || !/\.xfdl$/i.test(relative) || !relativeInside(root, await realpath(file))) {
					throw new DeployError('프로젝트 내부의 화면만 미리 볼 수 있습니다.');
				}
				const destination = path.join(source, relative);
				await mkdir(path.dirname(destination), { recursive: true });
				await writeFile(destination, text, 'utf8');
			}
			await mkdir(output);
		} else {
			for (const file of files) {
				const input = path.join(project.rootDir, file);
				const resolved = await realpath(input);
				if (!relativeInside(root, resolved) || !(await lstat(input)).isFile()) {
					throw new DeployError('변경된 파일이 프로젝트 폴더 밖을 참조합니다.');
				}
				const destination = path.join(source, file);
				await mkdir(path.dirname(destination), { recursive: true });
				await cp(input, destination);
			}
		}

		const args = [
			'-P', path.join(source, path.basename(project.xprjPath)), '-O', output,
			'-B', sdk.nexacrolibPath, '-GENERATERULE', sdk.generatePath, '-BROWSER', browsers, '-L', log,
			...(options.es5 ? ['-JSVERSION', 'ECMAScript 5'] : []),
		];
		if (incremental) {
			args.push('-FILE', files.map(file => "'" + path.join(source, file) + "'").join(','));
		}
		await rm(log, { force: true });
		const result = await runDeployCommand(executable, args, source);
		const logText = await readFile(log, 'utf16le').catch(() => '');
		const summary = /Success\s+\d+,\s*Fail\s+(\d+)/i.exec(logText || result.stdout);
		const problems = parseDiagnostics(logText || result.stdout, source, project);
		if (result.exitCode || !summary || Number(summary[1])
			|| (options.rejectScriptErrors && problems.some(problem => /\.(?:xjs|xfdl)$/i.test(problem.file)))) {
			throw new DeployError('Nexacro 컴파일에 실패했습니다. 문제 탭에서 확인해 주세요.',
				problems.length ? problems : [{ file: project.xprjPath, message: 'Nexacro 빌드에서 오류가 보고되었습니다.' }]);
		}
		const artifacts = [
			'quickview.html', 'nexacrolib/framework/Framework.js', project.environmentFile + '.js',
			...project.adls.map(adl => adl.url + '.quickview.js'),
			...(incremental ? files.filter(file => /\.xfdl$/i.test(file)).map(file => file + '.js') : []),
		];
		for (const artifact of artifacts) {
			if (!(await stat(path.join(output, artifact)).catch(() => undefined))?.isFile()) {
				throw new DeployError('QuickView 실행에 필요한 빌드 파일이 생성되지 않았습니다.');
			}
		}
		const published = await mkdtemp(path.join(this.cache, 'publish-'));
		try {
			await this.copyTree(output, published);
		} catch (error) {
			await rm(published, { recursive: true, force: true });
			throw error;
		}
		const previous = this.published;
		this.published = published;
		// A later disk build must never reuse a discarded draft.
		this.signature = drafts.size ? undefined : signature;
		if (previous) {
			// Keep the old tree available while the caller switches the server to this snapshot.
			setTimeout(() => void rm(previous, { recursive: true, force: true }).catch(() => undefined), 5000).unref();
		}
		return published;
	}

	private copyTree(from: string, to: string, drafts?: ReadonlyMap<string, string>): Promise<void> {
		return cp(from, to, {
			recursive: true,
			filter: async file => {
				if (file === from) {
					return true;
				}
				const name = path.basename(file);
				if (excluded.test(name) || (drafts && (drafts.has(file) || name.toLowerCase() === 'nexacrolib'))) {
					return false;
				}
				return !(await lstat(file)).isSymbolicLink();
			},
		});
	}

	async dispose(): Promise<void> {
		this.closed = true;
		await this.tail;
		if (this.cache) {
			await rm(this.cache, { recursive: true, force: true });
		}
	}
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
