import path from 'node:path';
import * as vscode from 'vscode';
import { newFormXml } from '../core/xfdl';
import { findProjectRoot, loadNexacroProject, reverseServiceUri } from '../project/xprj';

const sizePattern = /^\s*([1-9]\d{0,4})\s*[x×*,]\s*([1-9]\d{0,4})\s*$/i;

/** 빈 화면을 만들고, 프로젝트의 form 서비스에 속하지 않으면 안내 문구를 반환한다. */
export async function writeForm(uri: vscode.Uri, width: number, height: number): Promise<string | undefined> {
	const root = await findProjectRoot(uri.fsPath);
	const project = root && await loadNexacroProject(root.xprjPath);
	const edit = new vscode.WorkspaceEdit();
	edit.createFile(uri, {
		overwrite: false,
		ignoreIfExists: false,
		contents: new TextEncoder().encode(newFormXml(path.basename(uri.fsPath, path.extname(uri.fsPath)), width, height, project?.screenIds[0])),
	});
	if (!await vscode.workspace.applyEdit(edit)) {
		throw new Error('파일을 만들지 못했습니다. 같은 이름의 파일이 있는지 확인해 주세요.');
	}
	if (!project) {
		return '상위 폴더에서 Nexacro N 프로젝트(.xprj)를 찾지 못해 QuickView를 사용할 수 없습니다.';
	}
	const service = reverseServiceUri(project, uri.fsPath)?.split('::')[0];
	if (!service || project.services.get(service)?.type !== 'form') {
		return '이 폴더는 typedefinition.xml에 form 서비스로 등록되어 있지 않습니다. QuickView를 사용하려면 서비스를 등록해 주세요.';
	}
	return undefined;
}

export function registerCreateForm(context: vscode.ExtensionContext): void {
	context.subscriptions.push(vscode.commands.registerCommand('for-nexacro-n.createForm', async (folder?: vscode.Uri) => {
		if (!vscode.workspace.isTrusted) {
			return;
		}
		try {
			const base = folder ?? vscode.workspace.workspaceFolders?.[0]?.uri;
			const chosen = await vscode.window.showSaveDialog({
				title: '새 Nexacro N 화면',
				defaultUri: base && vscode.Uri.joinPath(base, 'Form_New.xfdl'),
				filters: { 'Nexacro Form': ['xfdl'] },
			});
			if (!chosen) {
				return;
			}
			const size = await vscode.window.showInputBox({
				title: '화면 크기',
				prompt: '너비 x 높이(px)를 입력해 주세요.',
				value: '1280 x 720',
				validateInput: value => sizePattern.test(value) ? undefined : '예: 1280 x 720',
			});
			const match = size && sizePattern.exec(size);
			if (!match) {
				return;
			}
			const uri = /\.xfdl$/i.test(chosen.path) ? chosen : chosen.with({ path: chosen.path + '.xfdl' });
			const notice = await writeForm(uri, Number(match[1]), Number(match[2]));
			await vscode.commands.executeCommand('vscode.open', uri, { preview: false });
			if (notice) {
				void vscode.window.showWarningMessage(notice);
			}
		} catch (error) {
			void vscode.window.showErrorMessage('화면을 만들지 못했습니다: ' + (error instanceof Error ? error.message : String(error)));
		}
	}));
}
