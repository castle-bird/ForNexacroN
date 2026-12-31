import * as vscode from 'vscode';
import { registerApiTest } from './vscode/apiTest';
import { registerCodeTheme } from './vscode/codeTheme';
import { registerCreateForm } from './vscode/createForm';
import { registerFormatDocuments } from './vscode/format';
import { registerLinks } from './vscode/links';
import { DeployController } from './vscode/deploy';
import { GenerateController } from './vscode/generate';
import { ProjectPanelProvider, renderWebview } from './vscode/projectPanel';
import { ScreenSession, VIEW_TYPE } from './vscode/screenSession';
import { registerSetupCommands } from './vscode/setup';
import { ViewSettingsStore } from './vscode/viewSettings';
import { registerXjsLanguage } from './vscode/xjsLanguage';
import { registerXjsSupport } from './vscode/xjsSupport';

const sessions = new Set<ScreenSession>();

export function activate(context: vscode.ExtensionContext): void {
	const refreshSessions = () => {
		for (const session of sessions) {
			session.refreshResources();
		}
	};
	const generate = new GenerateController(context);
	const projectPanel = new ProjectPanelProvider(context, generate, refreshSessions);
	registerSetupCommands(context, () => {
		refreshSessions();
		projectPanel.refresh(true);
	});
	registerXjsSupport(context);
	registerXjsLanguage(context);
	registerCodeTheme(context, message => {
		for (const session of sessions) { session.post(message); }
	});
	registerCreateForm(context);
	registerLinks(context);
	registerApiTest(context);
	const deploy = new DeployController(context);
	const view = new ViewSettingsStore(context.globalState);
	context.subscriptions.push(
		registerFormatDocuments(),
		vscode.commands.registerCommand('for-nexacro-n.format', () => {
			for (const session of sessions) { session.command('formatKey'); }
		}),
		vscode.commands.registerCommand('for-nexacro-n.gotoSymbol', () => {
			for (const session of sessions) { session.command('gotoSymbol'); }
		}),
		vscode.commands.registerCommand('for-nexacro-n.generateCurrent', () => generate.generateCurrent()),
		vscode.commands.registerCommand('for-nexacro-n.generateAll', () => generate.generateAll()),
		projectPanel,
		generate,
		deploy,
		view,
		vscode.window.registerCustomEditorProvider(
			VIEW_TYPE,
			new DesignerProvider(context, deploy, view),
			{ webviewOptions: { retainContextWhenHidden: true } },
		),
	);
}

class DesignerProvider implements vscode.CustomTextEditorProvider {
	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly deploy: DeployController,
		private readonly view: ViewSettingsStore,
	) {}

	resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
		panel.webview.html = renderWebview(panel.webview, this.context.extensionUri, 'webview');
		const session = new ScreenSession(this.context, document, panel, this.deploy, this.view, vscode.Uri.joinPath(this.context.globalStorageUri, 'used-tables'));
		sessions.add(session);
		panel.onDidDispose(() => sessions.delete(session));
	}
}
