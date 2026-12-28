import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { analyzeFormCalls } from '../core/calls';
import type { IncludedScriptInfo, ToExtension, ToWebview } from '../core/protocol';
import { extractScriptBlock, isXfdl, planMinimalReplace, planScriptEdit } from '../core/xfdl';
import { preprocessXscript } from '../core/xscript';
import { inspectXmlEncoding } from '../project/encoding';
import { loadSdkMetaIndex } from '../project/metainfo';
import {
	loadNexacroProject,
	resolveServiceUri,
	reverseServiceUri,
	type NexacroProject,
} from '../project/xprj';
import { applyTextEdit } from './documentEdit';
import { getEditorSettings, getMetaCacheDir, pickProjectRoot, resolveInstall } from './setup';

export const VIEW_TYPE = 'for-nexacro-n.designer';

export class ScreenSession {
	private readonly disposables: vscode.Disposable[] = [];
	private disposed = false;
	private project?: NexacroProject;
	private editQueue: Promise<void> = Promise.resolve();
	private resourcesLoaded = false;

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly document: vscode.TextDocument,
		private readonly panel: vscode.WebviewPanel,
	) {
		this.disposables.push(
			panel.webview.onDidReceiveMessage((msg: ToExtension) => {
				void this.handleMessage(msg);
			}),
			vscode.workspace.onDidChangeTextDocument(event => {
				if (event.document.uri.toString() === this.document.uri.toString()) {
					void this.sendDocument();
					void this.refreshIncludes();
				}
			}),
			vscode.workspace.onDidSaveTextDocument(saved => {
				if (saved.uri.fsPath.toLowerCase().endsWith('.xjs')) {
					void this.refreshIncludes();
				}
			}),
			vscode.workspace.onDidChangeConfiguration(event => {
				if (event.affectsConfiguration('for-nexacro-n')) {
					void this.sendDocument();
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

	private async handleMessage(msg: ToExtension): Promise<void> {
		if (this.disposed) {
			return;
		}
		if (msg.type === 'ready') {
			await this.sendDocument();
			if (!this.resourcesLoaded) {
				this.resourcesLoaded = true;
				void this.loadProjectAndMeta();
			}
		} else if (msg.type === 'setCode') {
			this.enqueueEdit(() => this.applyCodeChange(msg.target, msg.version, msg.text));
		} else if (msg.type === 'openInclude') {
			await this.openIncludeFile(msg.specifier, msg.line);
		} else if (msg.type === 'openSetup') {
			await vscode.commands.executeCommand('for-nexacro-n.setup');
		} else if (msg.type === 'convertUtf8') {
			await this.convertDocumentToUtf8();
		}
	}

	private enqueueEdit(task: () => Promise<void>): void {
		this.editQueue = this.editQueue.then(task, task);
	}

	private async applyCodeChange(target: 'source' | 'script', version: number, nextText: string): Promise<void> {
		if (this.disposed) {
			return;
		}
		if (this.document.version !== version) {
			this.post({ type: 'codeAck', target, ok: false, version: this.document.version });
			await this.sendDocument();
			return;
		}
		const currentText = this.document.getText();
		let plan = target === 'source'
			? planMinimalReplace(currentText, nextText)
			: undefined;

		if (target === 'script') {
			const planned = planScriptEdit(currentText, nextText);
			if (planned.error) {
				this.post({ type: 'codeAck', target, ok: false, version: this.document.version, error: planned.error });
				return;
			}
			plan = planned.edit;
		}

		if (!plan) {
			this.post({ type: 'codeAck', target, ok: true, version: this.document.version });
			return;
		}
		const result = await applyTextEdit(this.document, version, plan);
		this.post({
			type: 'codeAck',
			target,
			ok: result.ok,
			version: result.version,
			error: result.error,
		});
		if (!result.ok) {
			await this.sendDocument();
		}
	}

	private async sendDocument(): Promise<void> {
		if (this.disposed) {
			return;
		}
		const text = this.document.getText();
		const scriptBlock = extractScriptBlock(text);
		const settings = getEditorSettings(this.document.uri);
		let encodingWarning: string | undefined;
		if (this.document.uri.scheme === 'file') {
			const raw = await vscode.workspace.fs.readFile(this.document.uri).then(undefined, () => undefined);
			if (raw) {
				const enc = inspectXmlEncoding(raw);
				if (enc.unsupportedByDeploy) {
					encodingWarning = `이 파일의 인코딩(${enc.declared ?? '비-UTF-8'})은 nexacrodeploy.exe에서 지원되지 않습니다. UTF-8로 변환해 주세요.`;
				}
			}
		}
		this.post({
			type: 'document',
			version: this.document.version,
			fileName: path.basename(this.document.uri.fsPath || this.document.fileName),
			text,
			scriptText: scriptBlock?.text ?? '',
			hasScriptBlock: Boolean(scriptBlock),
			isFdl: isXfdl(text),
			jsVersion: settings.jsVersion,
			encodingWarning,
		});
	}

	/**
	 * `earlySent` 패턴: 문서는 이미 웹뷰에 표시된 상태에서 프로젝트 모델·SDK `.info` 캐시·`include` 스크립트를 비동기로 채운다.
	 */
	private async loadProjectAndMeta(): Promise<void> {
		const fsPath = this.document.uri.fsPath;
		const rootInfo = fsPath ? await pickProjectRoot(this.context, fsPath) : undefined;
		if (this.disposed) {
			return;
		}

		let project: NexacroProject | undefined;
		if (rootInfo) {
			project = await loadNexacroProject(rootInfo.xprjPath).catch(() => undefined);
		}
		this.project = project;

		const install = await resolveInstall(this.context, this.document.uri, project?.sdkVersion);
		if (this.disposed) {
			return;
		}

		if (project) {
			this.post({
				type: 'projectInfo',
				project: {
					projectName: project.name,
					xprjPath: project.xprjPath,
					screenIds: project.screenIds,
					servicePrefixes: [...project.services.keys()],
					globalDatasets: project.appVariables.datasets,
					formServiceUri: fsPath ? reverseServiceUri(project, fsPath) : undefined,
					sdkVersion: install.sdk?.version,
					toolsFound: Boolean(install.deployExePath),
					sdkFound: Boolean(install.sdk),
				},
			});
		} else {
			this.post({ type: 'projectInfo', project: undefined });
		}

		await this.refreshIncludes();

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
			if (!this.disposed) {
				this.post({ type: 'metainfo', meta: index, source: fromCache ? 'cache' : 'parsed' });
			}
		} catch {
			if (!this.disposed) {
				this.post({ type: 'metainfo', meta: undefined, source: 'missing' });
			}
		}
	}

	private async refreshIncludes(): Promise<void> {
		if (this.disposed) {
			return;
		}
		const scriptBlock = extractScriptBlock(this.document.getText());
		if (!scriptBlock) {
			this.post({ type: 'includes', files: [] });
			return;
		}
		const pre = preprocessXscript(scriptBlock.text);
		const files: IncludedScriptInfo[] = [];
		for (const inc of pre.includes) {
			const resolvedPath = this.project ? resolveServiceUri(this.project, inc.specifier) : undefined;
			let symbols: IncludedScriptInfo['symbols'] = [];
			if (resolvedPath) {
				try {
					const rawXjs = await readFile(resolvedPath, 'utf8');
					const xjsScript = extractScriptBlock(rawXjs);
					const code = xjsScript ? xjsScript.text : rawXjs;
					const analyzed = analyzeFormCalls(code);
					symbols = analyzed.symbols.map(sym => ({
						name: sym.name,
						params: sym.params,
						doc: sym.doc,
						line: sym.line,
					}));
				} catch {
					// 누락 파일은 resolvedPath만 전달해 경고 표시 가능
				}
			}
			files.push({ specifier: inc.specifier, resolvedPath, symbols });
		}
		if (!this.disposed) {
			this.post({ type: 'includes', files });
		}
	}

	private async openIncludeFile(specifier: string, line?: number): Promise<void> {
		if (!this.project) {
			void vscode.window.showWarningMessage('프로젝트(.xprj)를 찾지 못해 include 경로를 열 수 없습니다.');
			return;
		}
		const resolved = resolveServiceUri(this.project, specifier);
		if (!resolved) {
			void vscode.window.showWarningMessage(`서비스 경로를 해석할 수 없습니다: ${specifier}`);
			return;
		}
		try {
			const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(resolved));
			const editor = await vscode.window.showTextDocument(doc, { preview: false });
			if (line && line > 0) {
				const block = extractScriptBlock(doc.getText());
				const baseLine = block ? doc.positionAt(block.contentStart).line : 0;
				const pos = new vscode.Position(baseLine + line - 1, 0);
				editor.selection = new vscode.Selection(pos, pos);
				editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
			}
		} catch {
			void vscode.window.showWarningMessage(`파일을 열 수 없습니다: ${resolved}`);
		}
	}

	private async convertDocumentToUtf8(): Promise<void> {
		if (this.document.uri.scheme !== 'file') {
			return;
		}
		if (this.document.isDirty) {
			void vscode.window.showWarningMessage('저장하지 않은 변경이 있습니다. 먼저 저장하거나 되돌린 뒤 UTF-8로 변환해 주세요.');
			return;
		}
		const text = this.document.getText().replace(
			/(<\?xml[^>]*encoding\s*=\s*["'])([^"']+)(["'])/i,
			'$1utf-8$3',
		);
		const bom = Buffer.from([0xef, 0xbb, 0xbf]);
		await writeFile(this.document.uri.fsPath, Buffer.concat([bom, Buffer.from(text, 'utf8')]));
		void vscode.window.showInformationMessage('파일을 UTF-8(BOM)으로 변환했습니다.');
		await this.sendDocument();
	}

	private post(msg: ToWebview): void {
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
