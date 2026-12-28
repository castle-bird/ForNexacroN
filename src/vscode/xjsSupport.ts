import * as vscode from 'vscode';
import { extractScriptBlock } from '../core/xfdl';
import { lintXscript, preprocessXscript } from '../core/xscript';
import { findProjectRoot, loadNexacroProject, resolveServiceUri } from '../project/xprj';
import { getEditorSettings } from './setup';

/**
 * 일반 VS Code 텍스트 편집기로 열린 `.xjs`(XML 래퍼) 파일에
 * `xscript5.1` 호환성 진단(CDATA 오프셋 보정)과 `include "Prefix::*.xjs"` 정의 이동을 제공한다.
 */
export function registerXjsSupport(context: vscode.ExtensionContext): void {
	const collection = vscode.languages.createDiagnosticCollection('for-nexacro-n-xjs');

	const updateDiagnostics = (doc: vscode.TextDocument) => {
		if (doc.languageId !== 'xjs' && !doc.fileName.toLowerCase().endsWith('.xjs')) {
			return;
		}
		const text = doc.getText();
		const block = extractScriptBlock(text);
		if (!block) {
			collection.set(doc.uri, [
				new vscode.Diagnostic(
					new vscode.Range(0, 0, 0, Math.min(text.length, 40)),
					'Nexacro N .xjs 파일은 <Script type="xscript5.1"><![CDATA[...]]></Script> XML 래퍼 형식이어야 합니다.',
					vscode.DiagnosticSeverity.Error,
				),
			]);
			return;
		}
		const { jsVersion } = getEditorSettings(doc.uri);
		const issues = lintXscript(block.text, jsVersion);
		const diagnostics = issues.map((issue) => {
			const start = doc.positionAt(block.contentStart + issue.from);
			const end = doc.positionAt(block.contentStart + Math.max(issue.to, issue.from + 1));
			const diag = new vscode.Diagnostic(
				new vscode.Range(start, end),
				issue.message,
				issue.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning,
			);
			diag.code = issue.code;
			diag.source = 'ForNexacroN';
			return diag;
		});
		collection.set(doc.uri, diagnostics);
	};

	for (const doc of vscode.workspace.textDocuments) {
		updateDiagnostics(doc);
	}

	context.subscriptions.push(
		collection,
		vscode.workspace.onDidOpenTextDocument(updateDiagnostics),
		vscode.workspace.onDidChangeTextDocument(event => updateDiagnostics(event.document)),
		vscode.workspace.onDidCloseTextDocument(doc => collection.delete(doc.uri)),
		vscode.languages.registerDefinitionProvider(
			{ language: 'xjs', scheme: 'file' },
			{
				async provideDefinition(doc, position): Promise<vscode.Location | undefined> {
					const block = extractScriptBlock(doc.getText());
					if (!block) {
						return undefined;
					}
					const offset = doc.offsetAt(position) - block.contentStart;
					if (offset < 0 || offset > block.text.length) {
						return undefined;
					}
					const pre = preprocessXscript(block.text);
					const hit = pre.includes.find(inc => offset >= inc.specStart && offset <= inc.specEnd);
					if (!hit) {
						return undefined;
					}
					const root = await findProjectRoot(doc.uri.fsPath);
					if (!root) {
						return undefined;
					}
					const project = await loadNexacroProject(root.xprjPath).catch(() => undefined);
					const resolved = project ? resolveServiceUri(project, hit.specifier) : undefined;
					if (!resolved) {
						return undefined;
					}
					return new vscode.Location(vscode.Uri.file(resolved), new vscode.Position(0, 0));
				},
			},
		),
	);
}
