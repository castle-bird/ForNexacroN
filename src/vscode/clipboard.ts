import * as vscode from 'vscode';
import type { ToExtension, ToWebview } from '../core/protocol';

const lines = (text: string) => text.replace(/\r\n/g, '\n');

/** Every screen of this window takes its turn, so that a paste sees the copy before it. */
let queue = Promise.resolve();

/**
 * Carries copied components and Datasets to the other screens, also those of another window. The system clipboard gets
 * their tags as text. It also tells whether they are still the last thing that was copied.
 */
export class ScreenClipboard {
	constructor(private readonly file: vscode.Uri, private readonly post: (message: ToWebview) => void) {}

	handle(msg: ToExtension): boolean {
		if (msg.type === 'copy') {
			queue = queue.then(() => this.copy(msg.text, msg.clip))
				.catch(() => void vscode.window.showErrorMessage('클립보드에 복사하지 못했습니다.'));
			return true;
		}
		if (msg.type === 'paste') {
			queue = queue.then(async () => this.post({ type: 'clip', clip: await this.read() }));
			return true;
		}
		return false;
	}

	private async copy(text: string, clip: string) {
		await vscode.workspace.fs.writeFile(this.file, new TextEncoder().encode(JSON.stringify({ text, clip })));
		await vscode.env.clipboard.writeText(text);
	}

	private async read(): Promise<string | undefined> {
		try {
			const { text, clip } = JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(this.file))) as { text: string; clip: string };
			return lines(await vscode.env.clipboard.readText()) === lines(text) ? clip : undefined;
		} catch {
			// Nothing was copied yet.
			return undefined;
		}
	}
}
