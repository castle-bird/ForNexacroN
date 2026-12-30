import * as vscode from 'vscode';
import { extractScriptBlock, scriptOffsetToXml, xmlOffsetToScript } from '../core/xfdl';
import { lintXscript, preprocessXscript } from '../core/xscript';
import { loadNexacroProject, resolveServiceUriSafe } from '../project/xprj';
import { getEditorSettings, pickProjectRoot } from './setup';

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
		if (block.readonlyReason) {
			collection.set(doc.uri, [
				new vscode.Diagnostic(
					new vscode.Range(doc.positionAt(block.tagStart), doc.positionAt(block.tagEnd)),
					block.readonlyReason,
					vscode.DiagnosticSeverity.Warning,
				),
			]);
			return;
		}
		const { jsVersion } = getEditorSettings(doc.uri);
		const issues = lintXscript(block.text, jsVersion);
		const diagnostics = issues.map((issue) => {
			const start = doc.positionAt(scriptOffsetToXml(text, block, issue.from));
			const end = doc.positionAt(scriptOffsetToXml(text, block, Math.max(issue.to, issue.from + 1)));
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

	const refreshAllOpen = () => {
		for (const doc of vscode.workspace.textDocuments) {
			updateDiagnostics(doc);
		}
	};
	refreshAllOpen();

	context.subscriptions.push(
		collection,
		vscode.workspace.onDidOpenTextDocument(updateDiagnostics),
		vscode.workspace.onDidChangeTextDocument(event => updateDiagnostics(event.document)),
		vscode.workspace.onDidCloseTextDocument(doc => collection.delete(doc.uri)),
		vscode.workspace.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration('for-nexacro-n.jsVersion')) {
				refreshAllOpen();
			}
		}),
		vscode.languages.registerDefinitionProvider(
			{ language: 'xjs', scheme: 'file' },
			{
				async provideDefinition(doc, position): Promise<vscode.Location | undefined> {
					const text = doc.getText();
					const block = extractScriptBlock(text);
					if (!block || block.readonlyReason) {
						return undefined;
					}
					const xmlOffset = doc.offsetAt(position);
					if (xmlOffset < block.contentStart || xmlOffset > block.contentEnd) {
						return undefined;
					}
					const offset = xmlOffsetToScript(text, block, xmlOffset);
					if (offset < 0 || offset > block.text.length) {
						return undefined;
					}
					const pre = preprocessXscript(block.text);
					const hit = pre.includes.find(inc => offset >= inc.specStart && offset <= inc.specEnd);
					if (!hit) {
						return undefined;
					}
					const root = await pickProjectRoot(context, doc.uri.fsPath);
					if (!root) {
						return undefined;
					}
					const project = await loadNexacroProject(root.xprjPath).catch(() => undefined);
					const resolved = project ? await resolveServiceUriSafe(project, hit.specifier) : undefined;
					if (!resolved) {
						return undefined;
					}
					return new vscode.Location(vscode.Uri.file(resolved), new vscode.Position(0, 0));
				},
			},
		),
	);
}
