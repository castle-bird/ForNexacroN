import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import type { ToWebview } from '../../core/protocol';
import { ScreenClipboard } from '../../vscode/clipboard';

suite('Clipboard shared by screens', () => {
	test('a copy reaches another screen until something else is copied', async () => {
		const before = await vscode.env.clipboard.readText();
		const dir = await mkdtemp(path.join(tmpdir(), 'fnx-clip-'));
		const file = vscode.Uri.file(path.join(dir, 'new', 'clipboard.json'));
		const paste = () => new Promise<ToWebview>(resolve => new ScreenClipboard(file, resolve).handle({ type: 'paste' }));
		try {
			assert.deepEqual(await paste(), { type: 'clip', clip: undefined });
			new ScreenClipboard(file, () => undefined).handle({ type: 'copy', text: '<Button id="a"/>\n<Edit id="b"/>', clip: '{"id":1}' });
			assert.deepEqual(await paste(), { type: 'clip', clip: '{"id":1}' });
			assert.match(await vscode.env.clipboard.readText(), /^<Button id="a"\/>\r?\n<Edit id="b"\/>$/);
			await vscode.env.clipboard.writeText('다른 글자');
			assert.deepEqual(await paste(), { type: 'clip', clip: undefined });
		} finally {
			await vscode.env.clipboard.writeText(before);
			await rm(dir, { recursive: true, force: true });
		}
	});
});
