import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import type { GenerateState } from '../core/panelProtocol';
import { extractScriptBlock } from '../core/xfdl';
import { DeployError, ProjectBuild, relativeInside, type DeployDiagnostic } from '../project/deploy';
import { copyGeneratedOutput, generatedFiles, overwrittenFiles, resolveGenerateDir } from '../project/generate';
import { loadNexacroProject, type NexacroProject, type ProjectRootInfo } from '../project/xprj';
import { getEditorSettings, listProjectRoots, pickProjectRoot, resolveInstall, selectedProjectRoot } from './setup';

/** Every browser the tool knows, so the output works wherever it is deployed. */
const BROWSERS = ['Chrome', 'Firefox', 'Opera', 'Safari'];
const SOURCE = /\.(?:xfdl|xjs|xcss)$/i;

/** Something the user has to fix in the settings rather than in a source file. */
class SetupError extends Error {}

interface Session {
	build: ProjectBuild;
	/** Modification times of the project files. A change there affects every form. */
	stamp?: string;
}

/** 편집기에 열려 있는 `.xfdl`/`.xjs`/`.xcss`의 경로 */
export function activeSource(): string | undefined {
	const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
	const uri = input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText ? input.uri : undefined;
	return uri?.scheme === 'file' && SOURCE.test(uri.fsPath) ? uri.fsPath : undefined;
}

export function blockedReason(): string | undefined {
	if (process.platform !== 'win32' || vscode.env.remoteName) {
		return 'Generate는 로컬 Windows에서만 쓸 수 있습니다.';
	}
	return vscode.workspace.isTrusted ? undefined : '작업 영역을 신뢰해야 Generate를 쓸 수 있습니다.';
}

/** 설정한 출력 경로를 이 프로젝트의 절대 경로로 바꾼다. */
export function generateDir(root: ProjectRootInfo): ReturnType<typeof resolveGenerateDir> {
	const uri = vscode.Uri.file(root.xprjPath);
	const folder = vscode.workspace.getWorkspaceFolder(uri) ?? vscode.workspace.workspaceFolders?.[0];
	return resolveGenerateDir(vscode.workspace.getConfiguration('for-nexacro-n', uri).get<string>('generatePath', ''), {
		projectDir: root.rootDir,
		workspaceDir: folder?.uri.scheme === 'file' ? folder.uri.fsPath : undefined,
	});
}

/** 격리된 복사본을 빌드하고 결과 파일만 사용자가 지정한 폴더에 더한다. */
export class GenerateController implements vscode.Disposable {
	private readonly sessions = new Map<string, Session>();
	private readonly updates = new vscode.EventEmitter<GenerateState>();
	private readonly diagnostics = vscode.languages.createDiagnosticCollection('ForNexacroN Generate');
	/** Saved files waiting for an automatic Generate */
	private readonly saved = new Set<string>();
	private readonly ownSaves = new Set<string>();
	private readonly saveListener = vscode.workspace.onDidSaveTextDocument(doc => this.onSave(doc));
	private timer?: ReturnType<typeof setTimeout>;
	private tail: Promise<void> = Promise.resolve();
	private disposed = false;
	readonly onState = this.updates.event;
	state: GenerateState = { status: 'idle' };

	constructor(private readonly context: vscode.ExtensionContext) {}

	generateCurrent(): Promise<void> {
		return this.enqueue(async () => {
			const file = activeSource();
			if (!file) {
				throw new SetupError('xfdl, xjs, xcss 파일을 편집기에 연 다음 실행해 주세요.');
			}
			const root = await pickProjectRoot(this.context, file);
			if (!root) {
				throw new SetupError('이 파일이 속한 .xprj 프로젝트를 찾을 수 없습니다.');
			}
			await this.save(file);
			await this.generate(root, [file]);
		}, true);
	}

	generateAll(): Promise<void> {
		return this.enqueue(async () => {
			const file = activeSource();
			const root = await selectedProjectRoot(this.context, await listProjectRoots(file), file);
			if (!root) {
				throw new SetupError('작업 영역에서 .xprj 프로젝트를 찾을 수 없습니다.');
			}
			await this.generate(root);
		}, true);
	}

	private onSave(doc: vscode.TextDocument): void {
		const file = doc.uri.fsPath;
		if (this.ownSaves.delete(file) || doc.uri.scheme !== 'file' || !SOURCE.test(file) || blockedReason()
			|| !vscode.workspace.getConfiguration('for-nexacro-n', doc.uri).get<boolean>('autoGenerateOnSave', false)) {
			return;
		}
		this.saved.add(file);
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.enqueue(async () => {
			const groups = new Map<string, { root: ProjectRootInfo; files: string[] }>();
			for (const file of this.saved) {
				const root = await pickProjectRoot(this.context, file, false);
				if (root) {
					const group = groups.get(root.xprjPath) ?? { root, files: [] };
					group.files.push(file);
					groups.set(root.xprjPath, group);
				}
			}
			this.saved.clear();
			for (const { root, files } of groups.values()) {
				await this.generate(root, files);
			}
		}, false), 200);
	}

	/** Saves the open document so that the build reads what the editor shows. */
	private async save(file: string): Promise<void> {
		const doc = vscode.workspace.textDocuments.find(doc => doc.uri.scheme === 'file' && doc.uri.fsPath === file);
		if (!doc?.isDirty) {
			return;
		}
		this.ownSaves.add(doc.uri.fsPath);
		const ok = await doc.save();
		this.ownSaves.delete(doc.uri.fsPath);
		if (!ok) {
			throw new Error(`${path.basename(file)} 파일을 저장하지 못해 Generate를 멈췄습니다.`);
		}
	}

	/** One build at a time: a later build removes the output that an earlier one is still copying. */
	private enqueue(task: () => Promise<void>, asked: boolean): Promise<void> {
		this.tail = this.tail.then(async () => {
			if (this.disposed) {
				return;
			}
			try {
				await task();
			} catch (error) {
				await this.fail(error, asked);
			}
		});
		return this.tail;
	}

	private async generate(root: ProjectRootInfo, files?: string[]): Promise<void> {
		const blocked = blockedReason();
		const target = generateDir(root);
		if (blocked || 'problem' in target) {
			throw new SetupError(blocked ?? ('problem' in target ? target.problem : ''));
		}
		const name = files ? path.basename(files[0]) + (files.length > 1 ? ` 외 ${files.length - 1}개` : '')
			: path.basename(root.xprjPath, '.xprj') + ' 전체';
		this.setState({ status: 'building', message: name });
		const project = await loadNexacroProject(root.xprjPath);
		const uri = vscode.Uri.file(root.xprjPath);
		const install = await resolveInstall(this.context, uri, project.sdkVersion);
		if (!install.deployExePath || !install.sdk) {
			throw new SetupError('Nexacro N Tools와 SDK 경로를 설정해 주세요.');
		}
		const session = this.sessions.get(root.xprjPath)
			?? { build: new ProjectBuild(path.join(this.context.globalStorageUri.fsPath, 'generate')) };
		this.sessions.set(root.xprjPath, session);
		this.diagnostics.clear();
		const stamp = await projectStamp(project);
		const changes = files && stamp === session.stamp ? files : undefined;
		const output = await session.build.build(project, install.deployExePath, install.sdk, changes, undefined, {
			browsers: BROWSERS, es5: getEditorSettings(uri).jsVersion === 'es5', rejectScriptErrors: true,
		});
		session.stamp = stamp;
		if (this.disposed) {
			return;
		}
		const count = files ? await this.copyFiles(root, output, target.dir, files) : await this.copyAll(output, target.dir);
		if (count === undefined) {
			this.setState({ status: 'idle', message: '전체 Generate를 취소했습니다.' });
			return;
		}
		const complete = !files || (await stat(path.join(target.dir, 'nexacrolib')).catch(() => undefined))?.isDirectory();
		const message = `${name} · 결과 파일 ${count}개` + (complete ? '' : ' · 처음에는 전체 Generate가 필요합니다.');
		this.setState({ status: 'done', message, finishedAt: Date.now() });
		vscode.window.setStatusBarMessage(`$(pass) Generate 완료: ${message}`, 5000);
	}

	private async copyFiles(root: ProjectRootInfo, output: string, target: string, files: string[]): Promise<number> {
		const results: string[] = [];
		for (const file of files) {
			const own = await generatedFiles(output, [relativeInside(root.rootDir, file) ?? '']);
			if (!own.length) {
				throw new Error(`${path.basename(file)}에서 만들어진 파일이 없습니다. 프로젝트의 서비스나 테마에 등록된 파일인지 확인해 주세요.`);
			}
			results.push(...own);
		}
		return copyGeneratedOutput(output, target, [...new Set(results)]);
	}

	/** undefined: the user kept the files that were already in the folder. */
	private async copyAll(output: string, target: string): Promise<number | undefined> {
		const existing = await overwrittenFiles(output, target);
		if (existing.length) {
			const answer = await vscode.window.showWarningMessage(`출력 폴더에 이미 있는 ${existing.join(', ')} 파일을 덮어쓸까요?`,
				{ modal: true, detail: `${target}\n\nNexacro 결과가 처음 들어가는 폴더입니다. 다른 파일은 지우지 않습니다.` }, '덮어쓰기');
			if (answer !== '덮어쓰기') {
				return undefined;
			}
		}
		return copyGeneratedOutput(output, target);
	}

	private async fail(error: unknown, asked: boolean): Promise<void> {
		const code = (error as NodeJS.ErrnoException)?.code;
		let message = code && ['EACCES', 'EPERM', 'EBUSY', 'ENOENT', 'ENOTDIR', 'EEXIST'].includes(code)
			? `빌드 도구를 실행하거나 파일을 쓸 수 없습니다. (${code})`
			: error instanceof Error ? error.message : 'Generate를 완료하지 못했습니다.';
		if (error instanceof DeployError && error.diagnostics.length) {
			message = await this.showDiagnostics(error.diagnostics);
		}
		if (this.disposed) {
			return;
		}
		this.setState({ status: 'failed', message, finishedAt: Date.now() });
		if (!asked) {
			vscode.window.setStatusBarMessage('$(error) 저장 시 Generate에 실패했습니다.', 5000);
			return;
		}
		const settings = error instanceof SetupError ? ['프로젝트 설정 열기'] : [];
		// Not awaited: the queue must not wait until the user closes the message.
		void vscode.window.showErrorMessage('Generate 실패: ' + message, ...settings).then(answer =>
			answer && vscode.commands.executeCommand('for-nexacro-n.openProjectPanel'));
	}

	/** Lists the compile errors in the Problems view and returns the first one with its place. */
	private async showDiagnostics(entries: readonly DeployDiagnostic[]): Promise<string> {
		const grouped = new Map<string, vscode.Diagnostic[]>();
		let first = '';
		for (const entry of entries) {
			const text = await readFile(entry.file, 'utf8').catch(() => '');
			const lines = text.split(/\r\n|\n|\r/);
			// The tool counts lines from the start of the script.
			const script = entry.line && /\.(?:xfdl|xjs|xadl)$/i.test(entry.file) ? extractScriptBlock(text) : undefined;
			const offset = script ? text.slice(0, script.contentStart).split(/\r\n|\n|\r/).length - 1 : 0;
			const line = Math.min(lines.length - 1, Math.max(0, offset + (entry.line ?? 1) - 1));
			const diagnostic = new vscode.Diagnostic(new vscode.Range(line, 0, line, lines[line].length), entry.message);
			diagnostic.source = 'Nexacro Generate';
			grouped.set(entry.file, [...grouped.get(entry.file) ?? [], diagnostic]);
			first ||= path.basename(entry.file) + (entry.line ? ` ${line + 1}행` : '') + ': ' + entry.message;
		}
		for (const [file, items] of grouped) {
			this.diagnostics.set(vscode.Uri.file(file), items);
		}
		return first + (entries.length > 1 ? ` (문제 ${entries.length}개)` : '');
	}

	private setState(state: GenerateState): void {
		this.state = state;
		if (!this.disposed) {
			this.updates.fire(state);
		}
	}

	dispose(): void {
		this.disposed = true;
		clearTimeout(this.timer);
		this.saveListener.dispose();
		this.updates.dispose();
		this.diagnostics.dispose();
		for (const { build } of this.sessions.values()) {
			void build.dispose().catch(() => undefined);
		}
	}
}

async function projectStamp(project: NexacroProject): Promise<string> {
	const files = [project.xprjPath, ...[project.environmentFile, project.typeDefinitionFile, project.appVariablesFile,
		...project.adls.map(adl => adl.url)].map(file => path.resolve(project.rootDir, file))];
	const times = await Promise.all(files.map(file => stat(file).then(info => info.mtimeMs, () => 0)));
	return JSON.stringify([files, times]);
}
