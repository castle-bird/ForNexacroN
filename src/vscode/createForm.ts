import path from 'node:path';
import * as vscode from 'vscode';
import { newFormXml, newScriptXml } from '../core/xfdl';
import { findProjectRoot, loadNexacroProject, reverseServiceUri } from '../project/xprj';

const sizePattern = /^\s*([1-9]\d{0,4})\s*[x×*,]\s*([1-9]\d{0,4})\s*$/i;

async function createFile(uri: vscode.Uri, contents: string): Promise<void> {
	const edit = new vscode.WorkspaceEdit();
	edit.createFile(uri, { overwrite: false, ignoreIfExists: false, contents: new TextEncoder().encode(contents) });
	if (!await vscode.workspace.applyEdit(edit)) {
		throw new Error('파일을 만들지 못했습니다. 같은 이름의 파일이 있는지 확인해 주세요.');
	}
}

export const writeScript = (uri: vscode.Uri) => createFile(uri, newScriptXml());

/** 빈 화면을 만들고, 프로젝트의 form 서비스에 속하지 않으면 안내 문구를 반환한다. */
export async function writeForm(uri: vscode.Uri, width: number, height: number): Promise<string | undefined> {
	const root = await findProjectRoot(uri.fsPath);
	const project = root && await loadNexacroProject(root.xprjPath);
	await createFile(uri, newFormXml(path.basename(uri.fsPath, path.extname(uri.fsPath)), width, height, project?.screenIds[0]));
	if (!project) {
		return '상위 폴더에서 Nexacro N 프로젝트(.xprj)를 찾지 못해 QuickView를 사용할 수 없습니다.';
	}
	const service = reverseServiceUri(project, uri.fsPath)?.split('::')[0];
	if (!service || project.services.get(service)?.type !== 'form') {
		return '이 폴더는 typedefinition.xml에 form 서비스로 등록되어 있지 않습니다. QuickView를 사용하려면 서비스를 등록해 주세요.';
	}
	return undefined;
}

/** 저장할 자리를 묻는다. 확장자를 빼고 적어도 붙인다 */
async function chooseFile(folder: vscode.Uri | undefined, title: string, name: string, kind: string): Promise<vscode.Uri | undefined> {
	const ext = path.extname(name);
	const base = folder ?? vscode.workspace.workspaceFolders?.[0]?.uri;
	const chosen = await vscode.window.showSaveDialog({ title, defaultUri: base && vscode.Uri.joinPath(base, name), filters: { [kind]: [ext.slice(1)] } });
	return !chosen || chosen.path.toLowerCase().endsWith(ext) ? chosen : chosen.with({ path: chosen.path + ext });
}

export function registerCreateForm(context: vscode.ExtensionContext): void {
	context.subscriptions.push(vscode.commands.registerCommand('for-nexacro-n.createScript', async (folder?: vscode.Uri) => {
		if (!vscode.workspace.isTrusted) {
			return;
		}
		try {
			const uri = await chooseFile(folder, '새 Nexacro N 스크립트', 'common.xjs', 'Nexacro Script');
			if (uri) {
				await writeScript(uri);
				await vscode.window.showTextDocument(uri, { preview: false, selection: new vscode.Range(2, 0, 2, 0) });
			}
		} catch (error) {
			void vscode.window.showErrorMessage('스크립트를 만들지 못했습니다: ' + (error instanceof Error ? error.message : String(error)));
		}
	}), vscode.commands.registerCommand('for-nexacro-n.createForm', async (folder?: vscode.Uri) => {
		if (!vscode.workspace.isTrusted) {
			return;
		}
		try {
			const uri = await chooseFile(folder, '새 Nexacro N 화면', 'Form_New.xfdl', 'Nexacro Form');
			if (!uri) {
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
