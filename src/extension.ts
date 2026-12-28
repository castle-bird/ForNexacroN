import * as vscode from 'vscode';
import { ScreenSession, VIEW_TYPE } from './vscode/screenSession';

export function activate(context: vscode.ExtensionContext): void {
	context.subscriptions.push(
		vscode.window.registerCustomEditorProvider(
			VIEW_TYPE,
			new DesignerProvider(context.extensionUri),
			{ webviewOptions: { retainContextWhenHidden: true } },
		),
	);
}

class DesignerProvider implements vscode.CustomTextEditorProvider {
	constructor(private readonly extensionUri: vscode.Uri) {}

	resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
		const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
		panel.webview.options = {
			enableScripts: true,
			localResourceRoots: [dist],
		};
		panel.webview.html = renderHtml(panel.webview, dist);
		new ScreenSession(document, panel);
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
