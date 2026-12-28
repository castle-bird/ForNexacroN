import assert from 'node:assert/strict';
import path from 'node:path';
import * as vscode from 'vscode';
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
});
