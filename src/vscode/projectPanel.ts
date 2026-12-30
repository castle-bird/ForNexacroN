import { stat } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import {
	isPanelSetting, readPanelSetting, readPanelSettings, USER_SETTINGS,
	type FolderSetting, type FromPanel, type PanelAction, type PanelSettings, type PanelState, type PathState, type ToPanel,
} from '../core/panelProtocol';
import { relativeInside } from '../project/deploy';
import { validateSdkPath, validateToolsPath } from '../project/discover';
import { loadNexacroProject, type ProjectRootInfo } from '../project/xprj';
import { activeSource, blockedReason, generateDir, type GenerateController } from './generate';
import { listProjectRoots, rememberProjectRoot, resolveInstall, selectedProjectRoot, type ResolvedInstall } from './setup';

const VIEW_ID = 'for-nexacro-n.projectPanel';
const INSTALL_SETTINGS = ['for-nexacro-n.toolsPath', 'for-nexacro-n.sdkPath'];

/** 번들 하나(`dist/<entry>.js`, `dist/<entry>.css`)를 불러오는 웹뷰 문서. 모든 웹뷰가 같은 CSP를 쓴다. */
export function renderWebview(webview: vscode.Webview, extension: vscode.Uri, entry: 'webview' | 'panel'): string {
	const dist = vscode.Uri.joinPath(extension, 'dist');
	webview.options = { enableScripts: true, localResourceRoots: [dist] };
	const nonce = crypto.randomUUID().replaceAll('-', '');
	const uri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, file));
	return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; font-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri(entry + '.css')}">
</head>
<body>
<div id="root"></div>
<script type="module" nonce="${nonce}" src="${uri(entry + '.js')}"></script>
</body>
</html>`;
}

/** 활동 막대의 "프로젝트 설정 · Generate" 패널 */
export class ProjectPanelProvider implements vscode.WebviewViewProvider, vscode.Disposable {
	private view?: vscode.WebviewView;
	/** 레지스트리까지 찾는 느린 탐색이라 경로 설정이나 프로젝트가 바뀔 때만 다시 한다 */
	private install?: { key: string; found: Promise<ResolvedInstall> };
	/** 탭을 바꿀 때마다 작업 영역 전체를 다시 찾지 않도록 현재 파일의 폴더별로 기억한다 */
	private roots?: { dir: string; found: Promise<ProjectRootInfo[]> };
	private generation = 0;
	private timer?: ReturnType<typeof setTimeout>;
	/** 설정 저장은 온 순서대로 끝내고, Generate는 그 뒤에 시작한다 */
	private saving: Promise<void> = Promise.resolve();
	private readonly disposables: vscode.Disposable[];

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly generate: GenerateController,
		private readonly onSetupChanged: () => void,
	) {
		const projects = vscode.workspace.createFileSystemWatcher('**/*.xprj');
		const refresh = () => this.refresh();
		const refreshProjects = () => {
			this.roots = undefined;
			this.refresh();
		};
		this.disposables = [
			projects, projects.onDidCreate(refreshProjects), projects.onDidDelete(refreshProjects), projects.onDidChange(refresh),
			vscode.window.registerWebviewViewProvider(VIEW_ID, this),
			vscode.commands.registerCommand('for-nexacro-n.openProjectPanel', () => vscode.commands.executeCommand(VIEW_ID + '.focus')),
			generate.onState(state => this.post({ type: 'generate', state })),
			vscode.window.tabGroups.onDidChangeTabs(refresh),
			vscode.window.tabGroups.onDidChangeTabGroups(refresh),
			vscode.workspace.onDidChangeWorkspaceFolders(refreshProjects),
			vscode.workspace.onDidChangeConfiguration(event => {
				if (INSTALL_SETTINGS.some(key => event.affectsConfiguration(key))) {
					this.install = undefined;
				}
				if (event.affectsConfiguration('for-nexacro-n')) {
					refresh();
				}
			}),
		];
	}

	resolveWebviewView(view: vscode.WebviewView): void {
		this.view = view;
		view.webview.onDidReceiveMessage((message: FromPanel) => this.receive(message));
		view.onDidChangeVisibility(() => this.refresh());
		view.onDidDispose(() => {
			this.view = undefined;
		});
		view.webview.html = renderWebview(view.webview, this.context.extensionUri, 'panel');
	}

	/** `rediscover`: 설치 경로를 다시 확인한다 */
	refresh(rediscover = false): void {
		if (rediscover) {
			this.install = undefined;
			this.roots = undefined;
		}
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.sendState(), 50);
	}

	private post(message: ToPanel): void {
		void this.view?.webview.postMessage(message);
	}

	private receive(message: FromPanel): void {
		switch (message.type) {
			case 'ready':
				this.post({ type: 'generate', state: this.generate.state });
				return this.refresh();
			case 'set':
				if (isPanelSetting(message.key)) {
					void this.save(message.key, message.value);
				}
				return;
			case 'browse':
				void this.browse(message.key, message.index);
				return;
			case 'selectProject':
				void rememberProjectRoot(this.context, message.path).then(() => {
					this.onSetupChanged();
					this.refresh();
				});
				return;
			case 'run':
				void this.saving.then(() => this.run(message.action));
		}
	}

	private async run(action: PanelAction): Promise<void> {
		switch (action) {
			case 'generateCurrent':
				return this.generate.generateCurrent();
			case 'generateAll':
				return this.generate.generateAll();
			case 'rediscover':
				await resolveInstall(this.context, undefined, undefined, true);
				this.refresh(true);
				return this.onSetupChanged();
			case 'clearCache':
				await vscode.commands.executeCommand('for-nexacro-n.clearMetaCache');
				return;
			case 'openSettings':
				await vscode.commands.executeCommand(vscode.workspace.workspaceFolders
					? 'workbench.action.openWorkspaceSettingsFile' : 'workbench.action.openSettingsJson');
		}
	}

	private save<K extends keyof PanelSettings>(key: K, raw: unknown): Promise<void> {
		this.saving = this.saving.then(async () => {
			const value = readPanelSetting(key, raw);
			const config = vscode.workspace.getConfiguration('for-nexacro-n');
			const stored = config.inspect(key);
			// A path written in the workspace wins over the user setting, so it has to change there.
			const inWorkspace = key === 'quickViewProxyOrigins' ? false
				: USER_SETTINGS.has(key) ? stored?.workspaceValue !== undefined
					: Boolean(vscode.workspace.workspaceFolders);
			const empty = value === '' || (Array.isArray(value) && !value.length);
			const inherited = inWorkspace && stored?.globalValue !== undefined;
			await config.update(key, empty && !inherited ? undefined : value,
				inWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
		}).catch((error: unknown) => {
			void vscode.window.showErrorMessage('설정을 저장하지 못했습니다. ' + (error instanceof Error ? error.message : ''));
		}).then(() => this.refresh());
		return this.saving;
	}

	private async browse(key: FolderSetting, index?: number): Promise<void> {
		const [uri] = await vscode.window.showOpenDialog({
			canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: '폴더 선택',
		}) ?? [];
		if (!uri) {
			return;
		}
		const folder = uri.fsPath;
		if (key === 'toolsPath' || key === 'sdkPath') {
			const valid = key === 'toolsPath' ? (await validateToolsPath(folder))?.toolsPath : (await validateSdkPath(folder))?.sdkPath;
			if (!valid) {
				void vscode.window.showWarningMessage(key === 'toolsPath' ? '선택한 폴더에서 nexacrodeploy.exe를 찾지 못했습니다.'
					: '선택한 폴더에서 nexacrolib/nexacrolib.json과 generate 폴더를 찾지 못했습니다.');
				return;
			}
			return this.save(key, valid);
		}
		if (key === 'generatePath') {
			// The same base that a relative path is read from.
			const { root } = await this.projects();
			const base = (root && vscode.workspace.getWorkspaceFolder(vscode.Uri.file(root.xprjPath)))
				?? vscode.workspace.workspaceFolders?.[0];
			const relative = base && relativeInside(base.uri.fsPath, folder);
			return this.save(key, relative ? relative.replaceAll(path.sep, '/') : folder);
		}
		await this.saving;
		const roots = readPanelSetting('backendRoots', vscode.workspace.getConfiguration('for-nexacro-n').get('backendRoots'));
		roots[Math.min(index ?? roots.length, roots.length)] = folder;
		return this.save(key, roots);
	}

	private async projects(): Promise<{ file?: string; roots: ProjectRootInfo[]; root?: ProjectRootInfo }> {
		const file = activeSource();
		const dir = file ? path.dirname(file) : '';
		if (this.roots?.dir !== dir) {
			this.roots = { dir, found: listProjectRoots(file) };
		}
		const roots = await this.roots.found;
		return { file, roots, root: await selectedProjectRoot(this.context, roots, file) };
	}

	private async sendState(): Promise<void> {
		if (!this.view?.visible) {
			return;
		}
		const generation = ++this.generation;
		await this.saving;
		const state = await this.readState();
		if (generation === this.generation) {
			this.post({ type: 'state', state });
		}
	}

	private async readState(): Promise<PanelState> {
		const { file, roots, root } = await this.projects();
		const uri = root && vscode.Uri.file(root.xprjPath);
		const config = vscode.workspace.getConfiguration('for-nexacro-n', uri);
		const settings = readPanelSettings(key => config.get(key));
		const version = root && (await loadNexacroProject(root.xprjPath).catch(() => undefined))?.sdkVersion;
		const key = JSON.stringify([root?.xprjPath, version]);
		if (this.install?.key !== key) {
			this.install = { key, found: resolveInstall(this.context, uri, version) };
		}
		const found = await this.install.found;
		return {
			blocked: blockedReason(),
			projects: roots.map(({ xprjPath }) => ({ path: xprjPath, label: vscode.workspace.asRelativePath(xprjPath) })),
			project: root?.xprjPath,
			activeFile: file && path.basename(file),
			tools: installState(found.deployExePath, Boolean(settings.toolsPath && !await validateToolsPath(settings.toolsPath)), 'nexacrodeploy.exe를'),
			sdk: installState(found.sdk?.sdkPath, Boolean(settings.sdkPath && !await validateSdkPath(settings.sdkPath)), 'nexacrolib과 generate 폴더를', found.sdk?.version),
			output: await outputState(root),
			settings,
		};
	}

	dispose(): void {
		clearTimeout(this.timer);
		for (const item of this.disposables) {
			item.dispose();
		}
	}
}

function installState(resolved: string | undefined, wrong: boolean, what: string, detail?: string): PathState {
	if (!resolved) {
		return { status: 'missing', problem: wrong ? `입력한 경로에서 ${what} 찾지 못했습니다.` : '자동으로 찾지 못했습니다. 경로를 입력해 주세요.' };
	}
	return wrong ? { status: 'warning', resolved, detail, problem: `입력한 경로에서 ${what} 찾지 못해 자동으로 찾은 경로를 씁니다.` }
		: { status: 'ok', resolved, detail };
}

async function outputState(root?: ProjectRootInfo): Promise<PathState> {
	const target = root ? generateDir(root) : { problem: '.xprj 프로젝트를 찾으면 경로를 확인할 수 있습니다.' };
	if ('problem' in target) {
		return { status: 'missing', problem: target.problem };
	}
	const info = await stat(target.dir).catch(() => undefined);
	return info && !info.isDirectory() ? { status: 'missing', resolved: target.dir, problem: '폴더가 아니라 파일입니다.' }
		: { status: 'ok', resolved: target.dir, detail: info ? undefined : '새 폴더' };
}
