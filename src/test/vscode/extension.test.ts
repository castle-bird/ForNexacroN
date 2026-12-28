import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import { writeForm } from '../../vscode/createForm';
import { VIEW_TYPE } from '../../vscode/screenSession';

suite('ForNexacroN extension integration', () => {
	test('activates and opens synthetic .xfdl in custom editor', async () => {
		const ext = vscode.extensions.getExtension('castle-bird.for-nexacro-n');
		assert.ok(ext, '확장 castle-bird.for-nexacro-n을 찾지 못했습니다.');
		await ext.activate();
		assert.equal(ext.isActive, true);

		const fixture = vscode.Uri.file(path.resolve(ext.extensionPath, 'src/test/fixtures/Form_Sample.xfdl'));
		await vscode.commands.executeCommand('vscode.openWith', fixture, VIEW_TYPE);

		const opened = vscode.window.tabGroups.all
			.flatMap(group => group.tabs)
			.some(tab => tab.input instanceof vscode.TabInputCustom && tab.input.viewType === VIEW_TYPE);
		assert.equal(opened, true, 'for-nexacro-n.designer 커스텀 탭이 열리지 않았습니다.');

		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
	});

	test('creates a Studio-compatible form without overwriting an existing file', async () => {
		const ext = vscode.extensions.getExtension('castle-bird.for-nexacro-n')!;
		const dir = await mkdtemp(path.join(tmpdir(), 'fnx-create-'));
		try {
			await cp(path.resolve(ext.extensionPath, 'src/test/fixtures'), dir, { recursive: true });
			const uri = vscode.Uri.file(path.join(dir, 'Form-1.xfdl'));
			assert.equal(await writeForm(uri, 640, 480), undefined);
			assert.match(await writeForm(vscode.Uri.file(path.join(dir, 'unregistered', 'Form.xfdl')), 1, 1) ?? '', /form 서비스/);
			const text = await readFile(uri.fsPath, 'utf8');
			assert.ok(text.startsWith('\ufeff<?xml'));
			assert.equal(text.replaceAll('\r\n', '').includes('\n'), false);
			assert.match(text, /<Form id="Form_1" width="640" height="480" titletext="Form_1">/);
			assert.match(text, /<Layout width="640" height="480" screenid="Desktop_screen"\/>/);
			await assert.rejects(writeForm(uri, 1, 1));
			assert.equal(await readFile(uri.fsPath, 'utf8'), text);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
