import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import type { BuildStatus } from '../core/protocol';
import { extractScriptBlock, stripBom } from '../core/xfdl';
import { DeployError, ProjectBuild, relativeInside } from '../project/deploy';
import { QuickViewServer } from '../project/quickviewServer';
import { loadNexacroProject, mainAdl, resolveServiceUriSafe, reverseServiceUri } from '../project/xprj';
import { resolveInstall } from './setup';

interface Preview {
	build: ProjectBuild;
	server: QuickViewServer;
	files: Set<string>;
	forms: Set<string>;
	timer?: ReturnType<typeof setTimeout>;
	task?: Promise<boolean>;
	status: BuildStatus;
	message?: string;
	output?: string;
	theme?: string;
	diagnosticUris: vscode.Uri[];
}

export class DeployController implements vscode.Disposable {
	private readonly previews = new Map<string, Preview>();
	private readonly diagnostics = vscode.languages.createDiagnosticCollection('ForNexacroN Build');
	private readonly updates = new vscode.EventEmitter<{ project: string; status: BuildStatus; message?: string }>();
	readonly onStatus = this.updates.event;
	private readonly subscriptions = [
		vscode.workspace.onDidSaveTextDocument(doc => {
			if (doc.uri.scheme === 'file') {
				this.schedule([doc.uri.fsPath]);
			}
		}),
		vscode.workspace.onDidCreateFiles(event => this.schedule(event.files.map(file => file.fsPath), true)),
		vscode.workspace.onDidDeleteFiles(event => this.schedule(event.files.map(file => file.fsPath), true)),
		vscode.workspace.onDidRenameFiles(event => this.schedule(event.files.flatMap(file => [file.oldUri.fsPath, file.newUri.fsPath]), true)),
	];
	private disposed = false;

	constructor(private readonly context: vscode.ExtensionContext) {}

	theme(project: string): string | undefined {
		return this.previews.get(project)?.theme;
	}

	status(project: string): { status: BuildStatus; message?: string } {
		const preview = this.previews.get(project);
		return {
			status: preview?.status ?? (process.platform === 'win32' && !vscode.env.remoteName ? 'idle' : 'blocked'),
			message: preview?.message,
		};
	}

	async open(projectPath: string, document: vscode.TextDocument): Promise<void> {
		if (process.platform !== 'win32' || !vscode.workspace.isTrusted || vscode.env.remoteName) {
			void vscode.window.showWarningMessage('QuickView는 신뢰할 수 있는 로컬 Windows 작업 영역에서 사용할 수 있습니다.');
			return;
		}
		try {
			const project = await loadNexacroProject(projectPath);
			const form = reverseServiceUri(project, document.uri.fsPath);
			if (!form || !await resolveServiceUriSafe(project, form)) {
				throw new Error('현재 화면에 연결된 로컬 폼 서비스를 찾을 수 없습니다.');
			}
			const screen = mainAdl(project)?.screenId || project.screenIds[0];
			let preview = this.previews.get(projectPath);
			if (!preview) {
				preview = {
					build: new ProjectBuild(path.join(this.context.globalStorageUri.fsPath, 'quickview')),
					server: new QuickViewServer(), status: 'idle', files: new Set(), forms: new Set(), diagnosticUris: [],
				};
				this.previews.set(projectPath, preview);
			}
			preview.forms.add(document.uri.fsPath);
			while (preview.task) {
				await preview.task;
			}
			if (this.disposed) {
				return;
			}
			const ok = await this.run(projectPath, preview);
			if (ok && !this.disposed) {
				const relative = relativeInside(project.rootDir, document.uri.fsPath);
				if (!preview.output || !relative || !(await stat(path.join(preview.output, relative + '.js')).catch(() => undefined))?.isFile()) {
					throw new Error('현재 화면의 QuickView 빌드 파일이 생성되지 않았습니다.');
				}
				await vscode.env.openExternal(vscode.Uri.parse(await preview.server.url(form, screen)));
			} else if (!this.disposed) {
				void vscode.window.showWarningMessage('QuickView를 열지 못했습니다. 편집기 상단의 빌드 상태를 확인해 주세요.');
			}
		} catch (error) {
			void vscode.window.showErrorMessage(error instanceof Error ? error.message : 'QuickView를 열 수 없습니다.');
		}
	}

	private schedule(files: string[], full = false): void {
		for (const [project, preview] of this.previews) {
			const changed = files.filter(file => relativeInside(path.dirname(project), file));
			if (!changed.length) {
				continue;
			}
			for (const file of changed) {
				preview.files.add(full ? project : file);
			}
			clearTimeout(preview.timer);
			preview.timer = setTimeout(() => {
				void this.run(project, preview).catch(() => undefined);
			}, 200);
		}
	}

	private run(projectPath: string, preview: Preview): Promise<boolean> {
		if (!preview.task) {
			clearTimeout(preview.timer);
			const changes = [...preview.files];
			preview.files.clear();
			preview.task = this.build(projectPath, preview, changes).finally(() => {
				preview.task = undefined;
				if (preview.files.size && !this.disposed) {
					clearTimeout(preview.timer);
					void this.run(projectPath, preview).catch(() => undefined);
				}
			});
		}
		return preview.task;
	}

	private async build(projectPath: string, preview: Preview, changes: string[]): Promise<boolean> {
		this.setStatus(projectPath, preview, 'building');
		try {
			const project = await loadNexacroProject(projectPath);
			const uri = vscode.Uri.file(projectPath);
			const install = await resolveInstall(this.context, uri, project.sdkVersion);
			if (!install.deployExePath || !install.sdk) {
				this.setStatus(projectPath, preview, 'blocked', 'Nexacro N Tools와 SDK 경로를 설정해 주세요.');
				return false;
			}
			const origins = vscode.workspace.getConfiguration('for-nexacro-n', uri)
				.inspect<string[]>('quickViewProxyOrigins')?.globalValue;
			const proxies = [...project.services.values()].flatMap(service => {
				try {
					const url = new URL(service.url);
					return Array.isArray(origins) && origins.includes(url.origin) && ['http:', 'https:'].includes(url.protocol)
						&& !url.username && !url.password && !url.search && !url.hash
						? [{ prefix: service.prefixId, url: service.url }] : [];
				} catch {
					return [];
				}
			});
			const drafts = new Map<string, string>();
			for (const doc of vscode.workspace.textDocuments) {
				if (doc.isDirty && doc.uri.scheme === 'file' && preview.forms.has(doc.uri.fsPath)) {
					drafts.set(doc.uri.fsPath, doc.getText());
				}
			}
			const output = await preview.build.build(project, install.deployExePath, install.sdk, changes, drafts);
			if (this.disposed) {
				return false;
			}
			const themeId = project.themeId.match(/^theme::([\w-]+)$/)?.[1];
			// Application styles compile next to the theme, e.g. xcssrc::app.xcss to xcssrc_app_desktop_chrome.css.
			const sheets = ['theme', ...(mainAdl(project)?.styles ?? []).flatMap(uri => {
				const [, prefix, name] = /^([\w-]+)::([\w-]+)\.xcss$/.exec(uri) ?? [];
				return prefix ? [prefix + '_' + name] : [];
			})];
			preview.theme = themeId ? (await Promise.all(sheets.map(name => readFile(
				path.join(output, '_resource_', '_theme_', themeId, name + '_desktop_chrome.css'), 'utf8',
			).then(stripBom, () => '')))).join('\n') || undefined : undefined;
			if (this.disposed) {
				return false;
			}
			preview.server.publish(output, proxies);
			preview.output = output;
			this.clearDiagnostics(preview);
			this.setStatus(projectPath, preview, 'ready');
			return true;
		} catch (error) {
			if (this.disposed) {
				return false;
			}
			const blocked = ['EACCES', 'EPERM', 'ENOENT'].includes((error as NodeJS.ErrnoException)?.code ?? '');
			const message = error instanceof DeployError ? error.message
				: blocked ? '빌드 도구를 실행하거나 파일에 접근할 수 없습니다.' : '격리 빌드를 완료할 수 없습니다.';
			this.clearDiagnostics(preview);
			const entries = error instanceof DeployError && error.diagnostics.length
				? error.diagnostics : [{ file: projectPath, message }];
			const grouped = new Map<string, vscode.Diagnostic[]>();
			for (const entry of entries) {
				const file = (await stat(entry.file).catch(() => undefined))?.isFile() ? entry.file : projectPath;
				const text = await readFile(file, 'utf8').catch(() => '');
				const lines = text.split(/\r\n|\n|\r/);
				const script = entry.line && /\.(xfdl|xjs|xadl)$/i.test(file) ? extractScriptBlock(text) : undefined;
				const offset = script ? text.slice(0, script.contentStart).split(/\r\n|\n|\r/).length - 1 : 0;
				const line = Math.min(lines.length - 1, Math.max(0, offset + (entry.line ?? 1) - 1));
				const diagnostic = new vscode.Diagnostic(new vscode.Range(line, 0, line, lines[line].length), entry.message);
				diagnostic.source = 'Nexacro Deploy';
				const items = grouped.get(file) ?? [];
				items.push(diagnostic);
				grouped.set(file, items);
			}
			if (!this.disposed) {
				for (const [file, entries] of grouped) {
					const uri = vscode.Uri.file(file);
					this.diagnostics.set(uri, entries);
					preview.diagnosticUris.push(uri);
				}
				this.setStatus(projectPath, preview, blocked ? 'blocked' : 'failed', message);
			}
			return false;
		}
	}

	private clearDiagnostics(preview: Preview): void {
		for (const uri of preview.diagnosticUris) {
			this.diagnostics.delete(uri);
		}
		preview.diagnosticUris = [];
	}

	private setStatus(project: string, preview: Preview, status: BuildStatus, message?: string): void {
		preview.status = status;
		preview.message = message;
		this.updates.fire({ project, status, message });
	}

	dispose(): void {
		this.disposed = true;
		for (const preview of this.previews.values()) {
			clearTimeout(preview.timer);
			preview.server.dispose();
			void preview.build.dispose().catch(() => undefined);
		}
		this.diagnostics.dispose();
		this.updates.dispose();
		for (const subscription of this.subscriptions) {
			subscription.dispose();
		}
	}
}
