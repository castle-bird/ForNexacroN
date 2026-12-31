import { open } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import type { ToExtension, ToWebview } from '../core/protocol';
import { extractScriptBlock, isXfdl, planScriptEdit, planSourceEdit } from '../core/xfdl';
import { inspectXmlEncoding } from '../project/encoding';
import { ScreenClipboard } from './clipboard';
import { applyTextEdit } from './documentEdit';
import { ApiTestSession } from './apiTest';
import type { DeployController } from './deploy';
import { codeTheme, saveCustomizations } from './codeTheme';
import { formatCode } from './format';
import { gitInfo, onGitChange } from './gitBase';
import { LinkedFiles } from './links';
import { openSetting } from './settings';
import { ScreenResources } from './screenResources';
import { getEditorSettings } from './setup';
import { UsedTablesStore } from './tables';
import type { ViewSettingsStore } from './viewSettings';

export const VIEW_TYPE = 'for-nexacro-n.designer';

export class ScreenSession {
	private readonly disposables: vscode.Disposable[] = [];
	private disposed = false;
	private readonly resources: ScreenResources;
	private editQueue: Promise<void> = Promise.resolve();
	private resourcesLoaded = false;
	private encodingWarning?: string;
	private lockCheck = 0;
	private readonly links: LinkedFiles;
	private readonly tables: UsedTablesStore;
	private readonly api: ApiTestSession;
	private readonly clipboard: ScreenClipboard;

	constructor(
		context: vscode.ExtensionContext,
		private readonly document: vscode.TextDocument,
		private readonly panel: vscode.WebviewPanel,
		private readonly deploy: DeployController,
		private readonly view: ViewSettingsStore,
		/** Where the ERD files go unless the user picks a folder. */
		tablesFolder: vscode.Uri,
	) {
		this.resources = new ScreenResources(context, document, deploy, msg => this.post(msg), () => void this.links.reload());
		this.links = new LinkedFiles(document, context.workspaceState, msg => this.post(msg), () => this.resources.project);
		this.tables = new UsedTablesStore(document.uri, context.workspaceState, tablesFolder, async msg => this.post(msg));
		this.api = new ApiTestSession(
			document.uri.toString(),
			async msg => this.post(msg),
			file => void vscode.workspace.openTextDocument(vscode.Uri.file(file)).then(doc => vscode.window.showTextDocument(doc, { preview: false })),
		);
		this.clipboard = new ScreenClipboard(vscode.Uri.joinPath(context.globalStorageUri, 'clipboard.json'), msg => this.post(msg));
		this.disposables.push(
			this.resources,
			this.links,
			this.tables,
			this.api,
			onGitChange(() => this.post({ type: 'gitRefresh' })),
			view.onChange(values => this.post({ type: 'viewSettings', values })),
			deploy.onStatus(({ project, status, message }) => {
				if (this.resources.project?.xprjPath === project) {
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
					void this.resources.refreshIncludes(false);
					void this.resources.sendDesignImages();
				}
			}),
			vscode.workspace.onDidSaveTextDocument(saved => {
				if (saved.uri.toString() === this.document.uri.toString()) {
					this.lockCheck++;
					this.post({ type: 'fileLock', locked: false });
					void this.refreshEncodingWarning();
				} else if (/\.(?:js|xjs|xadl)$/i.test(saved.uri.fsPath)) {
					void this.resources.refreshIncludes(true);
				} else if (saved.uri.fsPath.toLowerCase().endsWith('.xcss')) {
					void this.resources.sendStyles();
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
					void this.resources.loadProjectAndMeta();
				}
			}),
			panel.onDidDispose(() => this.dispose()),
		);
	}

	/** 설정 변경 시 외부에서 메타정보/프로젝트 정보를 다시 불러온다. */
	public refreshResources(): void {
		if (!this.disposed) {
			void this.resources.loadProjectAndMeta();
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
		if (this.links.handle(msg) || this.tables.handle(msg) || this.api.handle(msg) || this.clipboard.handle(msg)) {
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
				void this.resources.loadProjectAndMeta();
			}
		} else if (msg.type === 'setCode') {
			this.enqueueEdit(() => this.applyCodeChange(msg.requestId, msg.target, msg.version, msg.text));
		} else if (msg.type === 'openInclude') {
			await this.resources.openIncludeFile(msg.specifier, msg.line);
		} else if (msg.type === 'setViewSettings') {
			await this.view.update(msg.values);
		} else if (msg.type === 'navigate') {
			await vscode.commands.executeCommand(msg.back ? 'workbench.action.navigateBack' : 'workbench.action.navigateForward');
		} else if (msg.type === 'openSetting') {
			await openSetting(msg.item, this.document.uri);
		} else if (msg.type === 'openQuickView' && this.resources.project) {
			await this.editQueue;
			void this.checkFileLock();
			await this.deploy.open(this.resources.project.xprjPath, this.document);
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
