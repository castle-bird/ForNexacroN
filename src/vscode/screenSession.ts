import path from 'node:path';
import * as vscode from 'vscode';
import type { ToExtension, ToWebview } from '../core/protocol';
import { isXfdl } from '../core/xfdl';

export const VIEW_TYPE = 'for-nexacro-n.designer';

export class ScreenSession {
	private readonly disposables: vscode.Disposable[] = [];
	private disposed = false;

	constructor(
		private readonly document: vscode.TextDocument,
		private readonly panel: vscode.WebviewPanel,
	) {
		this.disposables.push(
			panel.webview.onDidReceiveMessage((msg: ToExtension) => {
				if (msg.type === 'ready') {
					this.sendDocument();
				}
			}),
			vscode.workspace.onDidChangeTextDocument(event => {
				if (event.document.uri.toString() === this.document.uri.toString()) {
					this.sendDocument();
				}
			}),
			panel.onDidDispose(() => this.dispose()),
		);
	}

	private sendDocument(): void {
		if (this.disposed) {
			return;
		}
		const text = this.document.getText();
		const msg: ToWebview = {
			type: 'document',
			version: this.document.version,
			fileName: path.basename(this.document.uri.fsPath || this.document.fileName),
			text,
			isFdl: isXfdl(text),
		};
		void Promise.resolve(this.panel.webview.postMessage(msg)).catch(() => undefined);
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
