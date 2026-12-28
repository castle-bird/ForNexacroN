import * as vscode from 'vscode';
import type { TextEditPlan } from '../core/xfdl';

/**
 * 문서 버전을 확인한 뒤 단일 `WorkspaceEdit`(VS Code Undo 1단위)로 최소 텍스트 편집을 적용한다.
 */
export async function applyTextEdit(
	document: vscode.TextDocument,
	expectedVersion: number,
	plan: TextEditPlan,
): Promise<{ ok: boolean; version: number; error?: string }> {
	if (document.version !== expectedVersion) {
		return { ok: false, version: document.version, error: '문서가 이미 변경되어 편집을 적용하지 않았습니다.' };
	}
	const range = new vscode.Range(
		document.positionAt(plan.start),
		document.positionAt(plan.end),
	);
	const edit = new vscode.WorkspaceEdit();
	edit.replace(document.uri, range, plan.text);
	const applied = await vscode.workspace.applyEdit(edit);
	return {
		ok: applied,
		version: document.version,
		error: applied ? undefined : '문서 편집을 적용하지 못했습니다.',
	};
}
