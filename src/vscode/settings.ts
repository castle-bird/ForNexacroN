import * as vscode from 'vscode';
import { readSqlDialect, SQL_DIALECTS } from '../core/codeOptions';
import type { SettingItem } from '../core/protocol';

async function pickSqlDialect(uri: vscode.Uri) {
	const config = vscode.workspace.getConfiguration('for-nexacro-n', uri);
	const current = readSqlDialect(config.get('sqlDialect'));
	const picked = await vscode.window.showQuickPick(
		SQL_DIALECTS.map(label => ({ label, description: label === current ? '현재' : undefined })), { title: 'SQL 방언' });
	if (picked) {
		await config.update('sqlDialect', picked.label, vscode.ConfigurationTarget.Global);
	}
}

/** Runs an entry of the settings menu in the editor. */
export async function openSetting(item: SettingItem, uri: vscode.Uri) {
	switch (item) {
		case 'sqlDialect':
			return pickSqlDialect(uri);
		case 'themeColors':
			return vscode.commands.executeCommand('workbench.action.openSettingsJson',
				{ revealSetting: { key: 'for-nexacro-n.codeThemeCustomizations', edit: true } });
		case 'all':
			return vscode.commands.executeCommand('workbench.action.openSettings', '@ext:castle-bird.for-nexacro-n');
		case 'setup':
		case 'codeTheme':
		case 'importCodeTheme':
			return vscode.commands.executeCommand('for-nexacro-n.' + item);
	}
}
