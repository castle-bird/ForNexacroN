import { readFile } from 'node:fs/promises';
import * as vscode from 'vscode';
import { analyzeFormCalls } from '../core/calls';
import type { IncludedScriptInfo, ToWebview } from '../core/protocol';
import { extractScriptBlock } from '../core/xfdl';
import { parseXcss, type XcssFile } from '../core/xcss';
import { preprocessXscript } from '../core/xscript';
import { designImageReferences, readDesignImages } from '../project/designImages';
import { projectWrappers } from '../project/commonScripts';
import { loadSdkMetaIndex } from '../project/metainfo';
import {
	loadNexacroProject,
	resolveServiceUriSafe,
	reverseServiceUri,
	styleUris,
	type NexacroProject,
} from '../project/xprj';
import type { DeployController } from './deploy';
import { getEditorSettings, getMetaCacheDir, pickProjectRoot, resolveInstall } from './setup';

export class ScreenResources {
	project?: NexacroProject;
	private disposed = false;
	private resourceGen = 0;
	private includeGen = 0;
	private styleGen = 0;
	private imageGen = 0;
	private imageKey?: string;
	private styles: XcssFile[] = [];
	private lastIncludeKey = '';
	private nexacrolibPath?: string;

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly document: vscode.TextDocument,
		private readonly deploy: DeployController,
		private readonly post: (msg: ToWebview) => void,
		private readonly reloadLinks: () => void,
	) {}

	dispose(): void {
		this.disposed = true;
	}

	async loadProjectAndMeta(): Promise<void> {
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
		this.styles = [];
		this.imageKey = undefined;
		this.imageGen++;
		this.reloadLinks();
		this.post({ type: 'designTheme', css: project && this.deploy.theme(project.xprjPath) });
		void this.sendStyles();

		const install = await resolveInstall(this.context, this.document.uri, project?.sdkVersion);
		if (this.disposed || gen !== this.resourceGen) {
			return;
		}

		this.nexacrolibPath = install.sdk?.nexacrolibPath;

		if (project) {
			this.post({ type: 'buildStatus', ...this.deploy.status(project.xprjPath) });
			this.post({
				type: 'projectInfo',
				project: {
					projectName: project.name,
					xprjPath: project.xprjPath,
					screenIds: project.screenIds,
					servicePrefixes: [...project.services.keys()],
					serviceUrls: Object.fromEntries([...project.services.entries()].map(([id, svc]) => [id, svc.url])),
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

	async sendStyles(): Promise<void> {
		const { project } = this;
		const gen = ++this.styleGen;
		const files = await Promise.all((project ? styleUris(project) : []).map(async (uri): Promise<XcssFile[]> => {
			const file = await resolveServiceUriSafe(project!, uri);
			const text = file && await readFile(file, 'utf8').catch(() => undefined);
			return text ? [{ uri, rules: parseXcss(text) }] : [];
		}));
		if (!this.disposed && gen === this.styleGen && project === this.project) {
			this.styles = files.flat();
			this.post({ type: 'styles', files: this.styles });
			await this.sendDesignImages();
		}
	}

	async sendDesignImages(): Promise<void> {
		const { project } = this;
		const refs = project ? designImageReferences(this.document.getText(), this.styles) : [];
		const key = refs.join('\0');
		if (this.disposed || key === this.imageKey) {
			return;
		}
		this.imageKey = key;
		const gen = ++this.imageGen;
		const images = project ? await readDesignImages(project, refs) : {};
		if (!this.disposed && gen === this.imageGen) {
			this.post({ type: 'designImages', images });
		}
	}

	async refreshIncludes(force: boolean): Promise<void> {
		if (this.disposed) {
			return;
		}
		const scriptBlock = extractScriptBlock(this.document.getText());
		if (!scriptBlock) {
			// 읽는 중이던 include 결과가 뒤늦게 목록을 되살리지 않게 한다
			this.includeGen++;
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
					const analyzed = analyzeFormCalls(code);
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
			// 큰 프로젝트를 훑는 동안 SDK 메타정보를 기다리게 하지 않는다
			void this.sendWrappers(gen, files.flatMap(file => file.resolvedPath ?? []));
		}
	}

	private async sendWrappers(gen: number, included: string[]): Promise<void> {
		const wrappers = this.project ? await projectWrappers(this.project, this.nexacrolibPath, included).catch(() => []) : [];
		if (!this.disposed && gen === this.includeGen) {
			this.post({ type: 'transactionWrappers', wrappers });
		}
	}

	async openIncludeFile(specifier: string, line?: number): Promise<void> {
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
}
