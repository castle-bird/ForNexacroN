import { open, readFile } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { analyzeFormCalls } from '../core/calls';
import type { IncludedScriptInfo, ToExtension, ToWebview } from '../core/protocol';
import { extractScriptBlock, isXfdl, planScriptEdit, planSourceEdit } from '../core/xfdl';
import { parseXcss, type XcssFile } from '../core/xcss';
import { preprocessXscript } from '../core/xscript';
import { inspectXmlEncoding } from '../project/encoding';
import { loadSdkMetaIndex } from '../project/metainfo';
import {
	loadNexacroProject,
	resolveServiceUriSafe,
	reverseServiceUri,
	styleUris,
	type NexacroProject,
} from '../project/xprj';
import { applyTextEdit } from './documentEdit';
import type { DeployController } from './deploy';
import { codeTheme, saveCustomizations } from './codeTheme';
import { formatCode } from './format';
import { gitInfo, onGitChange } from './gitBase';
import { LinkedFiles } from './links';
import { openSetting } from './settings';
import { getEditorSettings, getMetaCacheDir, pickProjectRoot, resolveInstall } from './setup';
import type { ViewSettingsStore } from './viewSettings';

export const VIEW_TYPE = 'for-nexacro-n.designer';

export class ScreenSession {
	private readonly disposables: vscode.Disposable[] = [];
	private disposed = false;
	private project?: NexacroProject;
	private editQueue: Promise<void> = Promise.resolve();
	private resourcesLoaded = false;
	private resourceGen = 0;
	private includeGen = 0;
	private styleGen = 0;
	private encodingWarning?: string;
	private lockCheck = 0;
	private lastIncludeKey = '';
	private readonly links: LinkedFiles;

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly document: vscode.TextDocument,
		private readonly panel: vscode.WebviewPanel,
		private readonly deploy: DeployController,
		private readonly view: ViewSettingsStore,
	) {
		this.links = new LinkedFiles(document, context.workspaceState, msg => this.post(msg), () => this.project);
		this.disposables.push(
			this.links,
			onGitChange(() => this.post({ type: 'gitRefresh' })),
			view.onChange(values => this.post({ type: 'viewSettings', values })),
			deploy.onStatus(({ project, status, message }) => {
				if (this.project?.xprjPath === project) {
					this.post({ type: 'buildStatus', status, message });
					if (status === 'ready') {
						this.post({ type: 'designTheme', css: deploy.theme(project) });
					}
				}
			}),
			panel.webview.onDidReceiveMessage((msg: ToExtension) => {
				void this.handleMessage(msg);
			}),
			vscode.workspace.onDidChangeTextDocument(event => {
				if (event.document.uri.toString() === this.document.uri.toString()) {
					this.sendDocumentSync();
					void this.refreshIncludes(false);
				}
			}),
			vscode.workspace.onDidSaveTextDocument(saved => {
				if (saved.uri.toString() === this.document.uri.toString()) {
					this.lockCheck++;
					this.post({ type: 'fileLock', locked: false });
					void this.refreshEncodingWarning();
				} else if (saved.uri.fsPath.toLowerCase().endsWith('.xjs')) {
					void this.refreshIncludes(true);
				} else if (saved.uri.fsPath.toLowerCase().endsWith('.xcss')) {
					void this.sendStyles();
				}
			}),
			vscode.window.onDidChangeWindowState(state => {
				if (state.focused && panel.active) {
					void this.checkFileLock();
				}
			}),
			vscode.workspace.onDidChangeConfiguration(event => {
				if (event.affectsConfiguration('for-nexacro-n')) {
					this.sendDocumentSync();
					void this.loadProjectAndMeta();
				}
			}),
			panel.onDidDispose(() => this.dispose()),
		);
	}

	/** 설정 변경 시 외부에서 메타정보/프로젝트 정보를 다시 불러온다. */
	public refreshResources(): void {
		if (!this.disposed) {
			void this.loadProjectAndMeta();
		}
	}

	command(type: 'gotoSymbol' | 'formatKey'): void {
		if (this.panel.active) { this.post({ type }); }
	}

	private async handleMessage(msg: ToExtension): Promise<void> {
		if (this.disposed) {
			return;
		}
		if (msg.type === 'format') {
			const { id, target, text } = msg;
			try {
				const linked = typeof target === 'number' ? await this.links.documentFor(target) : undefined;
				if (target !== 'script' && !linked) { throw new Error('포맷할 수 없는 문서입니다.'); }
				this.post({ type: 'formatted', id, text: await formatCode(text, linked) });
			} catch (error) {
				this.post({ type: 'formatted', id, error: error instanceof Error ? error.message : '포맷하지 못했습니다.' });
			}
			return;
		}
		if (msg.type === 'gitBase' || msg.type === 'gitBlame') {
			if (!vscode.workspace.isTrusted || (msg.type === 'gitBlame' && !this.view.get().codeBlame)) { return; }
			const doc = typeof msg.target === 'number' ? await this.links.documentFor(msg.target) : this.document;
			if (doc) { await gitInfo(doc, msg).then(result => this.post(result), () => undefined); }
			return;
		}
		if (msg.type === 'saveThemeCustomizations') {
			await saveCustomizations(msg.common, msg.own).catch(() => {
				this.post({ type: 'codeTheme', ...codeTheme() });
				void vscode.window.showErrorMessage('테마 색을 저장하지 못했습니다.');
			});
			return;
		}
		if (this.links.handle(msg)) {
			return;
		}
		if (msg.type === 'ready') {
			this.post({ type: 'codeTheme', ...codeTheme() });
			this.post({ type: 'viewSettings', values: this.view.get() });
			void this.links.reload();
			void this.checkFileLock();
			await this.refreshEncodingWarning(false);
			this.sendDocumentSync();
			if (!this.resourcesLoaded) {
				this.resourcesLoaded = true;
				void this.loadProjectAndMeta();
			}
		} else if (msg.type === 'setCode') {
			this.enqueueEdit(() => this.applyCodeChange(msg.requestId, msg.target, msg.version, msg.text));
		} else if (msg.type === 'openInclude') {
			await this.openIncludeFile(msg.specifier, msg.line);
		} else if (msg.type === 'setViewSettings') {
			await this.view.update(msg.values);
		} else if (msg.type === 'openSetting') {
			await openSetting(msg.item, this.document.uri);
		} else if (msg.type === 'openQuickView' && this.project) {
			await this.editQueue;
			void this.checkFileLock();
			await this.deploy.open(this.project.xprjPath, this.document);
		}
	}

	private async checkFileLock(): Promise<void> {
		if (process.platform !== 'win32' || this.document.uri.scheme !== 'file') {
			return;
		}
		const check = ++this.lockCheck;
		let locked = false;
		try {
			// Open an existing file without truncating it or changing its contents.
			const handle = await open(this.document.uri.fsPath, 'r+');
			await handle.close();
		} catch (error) {
			locked = (error as NodeJS.ErrnoException).code === 'EBUSY';
		}
		if (!this.disposed && check === this.lockCheck) {
			this.post({ type: 'fileLock', locked });
		}
	}

	private enqueueEdit(task: () => Promise<void>): void {
		this.editQueue = this.editQueue.then(task, task);
	}

	private async applyCodeChange(
		requestId: number,
		target: 'source' | 'script',
		version: number,
		nextText: string,
	): Promise<void> {
		if (this.disposed) {
			return;
		}
		if (this.document.version !== version) {
			this.post({
				type: 'codeAck',
				requestId,
				target,
				ok: false,
				version: this.document.version,
				reason: 'conflict',
				error: '문서가 외부에서 변경되어 최신 내용으로 다시 동기화했습니다.',
			});
			this.sendDocumentSync();
			return;
		}
		const currentText = this.document.getText();
		let plan = target === 'source'
			? planSourceEdit(currentText, nextText)
			: undefined;

		if (target === 'script') {
			const planned = planScriptEdit(currentText, nextText);
			if (planned.error) {
				this.post({
					type: 'codeAck',
					requestId,
					target,
					ok: false,
					version: this.document.version,
					reason: 'validation',
					error: planned.error,
				});
				return;
			}
			plan = planned.edit;
		}

		if (!plan) {
			this.post({ type: 'codeAck', requestId, target, ok: true, version: this.document.version });
			return;
		}
		const result = await applyTextEdit(this.document, version, plan);
		this.post({
			type: 'codeAck',
			requestId,
			target,
			ok: result.ok,
			version: result.version,
			reason: result.ok ? undefined : (result.version !== version ? 'conflict' : 'applyFailed'),
			error: result.error,
		});
		if (!result.ok) {
			this.sendDocumentSync();
		}
	}

	/**
	 * `version`과 `text`를 동기적으로 함께 캡처해 전송한다(비동기 대기 중 스냅샷·버전 역전 원천 차단).
	 */
	private sendDocumentSync(): void {
		if (this.disposed) {
			return;
		}
		const version = this.document.version;
		const text = this.document.getText();
		const scriptBlock = extractScriptBlock(text);
		const settings = getEditorSettings(this.document.uri);
		this.post({
			type: 'document',
			version,
			fileName: path.basename(this.document.uri.fsPath || this.document.fileName),
			text,
			scriptText: scriptBlock?.text ?? '',
			hasScriptBlock: Boolean(scriptBlock),
			scriptReadonlyReason: scriptBlock?.readonlyReason,
			isFdl: isXfdl(text),
			jsVersion: settings.jsVersion,
			encodingWarning: this.encodingWarning,
		});
	}

	/** 디스크 원본 바이트 인코딩은 최초 로드와 저장 시에만 검사한다(입력마다 디스크 재읽기 방지). */
	private async refreshEncodingWarning(resendIfChanged = true): Promise<void> {
		if (this.disposed || this.document.uri.scheme !== 'file') {
			return;
		}
		const raw = await vscode.workspace.fs.readFile(this.document.uri).then(undefined, () => undefined);
		let nextWarning: string | undefined;
		if (raw) {
			const enc = inspectXmlEncoding(raw);
			if (enc.unsupportedByDeploy) {
				nextWarning = `이 파일의 인코딩(${enc.declared ?? '비-UTF-8'})은 nexacrodeploy.exe에서 지원되지 않습니다. 한글 손상을 막기 위해 VS Code 상태 표시줄의 인코딩 메뉴에서 "인코딩하여 다시 열기(EUC-KR)" 후 "인코딩하여 저장(UTF-8)"을 사용해 변환해 주세요.`;
			}
		}
		const changed = nextWarning !== this.encodingWarning;
		this.encodingWarning = nextWarning;
		if (changed && resendIfChanged) {
			this.sendDocumentSync();
		}
	}

	private async loadProjectAndMeta(): Promise<void> {
		const gen = ++this.resourceGen;
		const fsPath = this.document.uri.fsPath;
		const rootInfo = fsPath ? await pickProjectRoot(this.context, fsPath) : undefined;
		if (this.disposed || gen !== this.resourceGen) {
			return;
		}

		let project: NexacroProject | undefined;
		if (rootInfo) {
			project = await loadNexacroProject(rootInfo.xprjPath).catch(() => undefined);
		}
		if (this.disposed || gen !== this.resourceGen) {
			return;
		}
		this.project = project;
		void this.links.reload();
		this.post({ type: 'designTheme', css: project && this.deploy.theme(project.xprjPath) });

		const install = await resolveInstall(this.context, this.document.uri, project?.sdkVersion);
		if (this.disposed || gen !== this.resourceGen) {
			return;
		}

		if (project) {
			this.post({ type: 'buildStatus', ...this.deploy.status(project.xprjPath) });
			this.post({
				type: 'projectInfo',
				project: {
					projectName: project.name,
					xprjPath: project.xprjPath,
					screenIds: project.screenIds,
					servicePrefixes: [...project.services.keys()],
					globalDatasets: project.appVariables.datasets,
					components: project.registeredComponents.map(component => component.id),
					formServiceUri: fsPath ? reverseServiceUri(project, fsPath) : undefined,
					sdkVersion: install.sdk?.version,
					toolsFound: Boolean(install.deployExePath),
					sdkFound: Boolean(install.sdk),
				},
			});
		} else {
			this.post({ type: 'projectInfo', project: undefined });
		}

		void this.sendStyles();
		await this.refreshIncludes(true);
		if (this.disposed || gen !== this.resourceGen) {
			return;
		}

		if (!install.sdk) {
			this.post({ type: 'metainfo', meta: undefined, source: 'missing' });
			return;
		}

		const settings = getEditorSettings(this.document.uri);
		try {
			const { index, fromCache } = await loadSdkMetaIndex({
				sdkPath: install.sdk.sdkPath,
				language: settings.metaLanguage,
				moduleUrls: project?.modules,
				cacheDir: getMetaCacheDir(this.context),
			});
			if (!this.disposed && gen === this.resourceGen) {
				this.post({ type: 'metainfo', meta: index, source: fromCache ? 'cache' : 'parsed' });
			}
		} catch {
			if (!this.disposed && gen === this.resourceGen) {
				this.post({ type: 'metainfo', meta: undefined, source: 'missing' });
			}
		}
	}

	private async sendStyles(): Promise<void> {
		const { project } = this;
		const gen = ++this.styleGen;
		const files = await Promise.all((project ? styleUris(project) : []).map(async (uri): Promise<XcssFile[]> => {
			const file = await resolveServiceUriSafe(project!, uri);
			const text = file && await readFile(file, 'utf8').catch(() => undefined);
			return text ? [{ uri, rules: parseXcss(text) }] : [];
		}));
		if (gen === this.styleGen && project === this.project) {
			this.post({ type: 'styles', files: files.flat() });
		}
	}

	private async refreshIncludes(force: boolean): Promise<void> {
		if (this.disposed) {
			return;
		}
		const scriptBlock = extractScriptBlock(this.document.getText());
		if (!scriptBlock) {
			this.lastIncludeKey = '';
			this.post({ type: 'includes', files: [] });
			return;
		}
		const pre = preprocessXscript(scriptBlock.text);
		const includeKey = `${this.project?.xprjPath ?? ''}|${pre.includes.map(i => i.specifier).join(',')}`;
		if (!force && includeKey === this.lastIncludeKey) {
			return;
		}
		this.lastIncludeKey = includeKey;
		const gen = ++this.includeGen;
		const settings = getEditorSettings(this.document.uri);

		const files: IncludedScriptInfo[] = [];
		for (const inc of pre.includes) {
			const resolved = this.project ? await resolveServiceUriSafe(this.project, inc.specifier) : undefined;
			if (this.disposed || gen !== this.includeGen) {
				return;
			}
			let symbols: IncludedScriptInfo['symbols'] = [];
			let validPath: string | undefined;
			if (resolved) {
				try {
					const rawXjs = await readFile(resolved, 'utf8');
					const xjsScript = extractScriptBlock(rawXjs);
					const code = xjsScript ? xjsScript.text : rawXjs;
					const analyzed = analyzeFormCalls(code, settings.transactionWrappers);
					symbols = analyzed.symbols.map(sym => ({
						name: sym.name,
						params: sym.params,
						doc: sym.doc,
						line: sym.line,
					}));
					validPath = resolved;
				} catch {
					validPath = undefined;
				}
			}
			files.push({ specifier: inc.specifier, resolvedPath: validPath, symbols });
		}
		if (!this.disposed && gen === this.includeGen) {
			this.post({ type: 'includes', files });
		}
	}

	private async openIncludeFile(specifier: string, line?: number): Promise<void> {
		if (!this.project) {
			void vscode.window.showWarningMessage('프로젝트(.xprj)를 찾지 못해 파일을 열 수 없습니다.');
			return;
		}
		const resolved = await resolveServiceUriSafe(this.project, specifier);
		if (!resolved) {
			void vscode.window.showWarningMessage(`서비스 경로에서 파일을 찾지 못했거나 접근할 수 없습니다: ${specifier}`);
			return;
		}
		try {
			if (/\.xfdl$/i.test(resolved)) {
				// Opens the designer, unlike showTextDocument.
				await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(resolved));
				return;
			}
			const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(resolved));
			const editor = await vscode.window.showTextDocument(doc, { preview: false });
			if (line && line > 0) {
				const block = extractScriptBlock(doc.getText());
				const baseLine = block && !block.readonlyReason ? doc.positionAt(block.contentStart).line : 0;
				const pos = new vscode.Position(baseLine + line - 1, 0);
				editor.selection = new vscode.Selection(pos, pos);
				editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
			}
		} catch {
			void vscode.window.showWarningMessage(`파일을 열 수 없습니다: ${resolved}`);
		}
	}

	post(msg: ToWebview): void {
		if (!this.disposed) {
			void Promise.resolve(this.panel.webview.postMessage(msg)).catch(() => undefined);
		}
	}

	private dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		for (const item of this.disposables) {
			item.dispose();
		}
		this.disposables.length = 0;
	}
}
