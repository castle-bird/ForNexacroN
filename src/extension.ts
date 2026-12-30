import * as vscode from 'vscode';
import { registerApiTest } from './vscode/apiTest';
import { registerCodeTheme } from './vscode/codeTheme';
import { registerCreateForm } from './vscode/createForm';
import { registerFormatDocuments } from './vscode/format';
import { registerLinks } from './vscode/links';
import { DeployController } from './vscode/deploy';
import { ScreenSession, VIEW_TYPE } from './vscode/screenSession';
import { registerSetupCommands } from './vscode/setup';
import { ViewSettingsStore } from './vscode/viewSettings';
import { registerXjsSupport } from './vscode/xjsSupport';

const sessions = new Set<ScreenSession>();

export function activate(context: vscode.ExtensionContext): void {
	registerSetupCommands(context, () => {
		for (const session of sessions) {
			session.refreshResources();
		}
	});
	registerXjsSupport(context);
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
		const dist = vscode.Uri.joinPath(this.context.extensionUri, 'dist');
		panel.webview.options = {
			enableScripts: true,
			localResourceRoots: [dist],
		};
		panel.webview.html = renderHtml(panel.webview, dist);
		const session = new ScreenSession(this.context, document, panel, this.deploy, this.view, vscode.Uri.joinPath(this.context.globalStorageUri, 'used-tables'));
		sessions.add(session);
		panel.onDidDispose(() => sessions.delete(session));
	}
}

function renderHtml(webview: vscode.Webview, dist: vscode.Uri): string {
	const nonce = crypto.randomUUID().replaceAll('-', '');
	const uri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, file));
	return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; font-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('webview.css')}">
</head>
<body>
<div id="root"></div>
<script type="module" nonce="${nonce}" src="${uri('webview.js')}"></script>
</body>
</html>`;
}
