import * as vscode from 'vscode';
import { applyPlans } from '../core/designEdit';
import type { MetaArgument } from '../core/metainfoTypes';
import { scriptCompletions, type ScriptOption } from '../core/scriptCompletion';
import { scriptHover, scriptSignature } from '../core/scriptHelp';
import { findFunction, isCode, type ScriptScope } from '../core/scriptScope';
import { extractSymbols } from '../core/symbols';
import { extractScriptBlock, planScriptEdit, scriptOffsetToXml, xmlOffsetToScript, type ScriptBlock } from '../core/xfdl';
import { preprocessXscript } from '../core/xscript';
import { loadCommonScripts, withCommonSymbols } from '../project/commonScripts';
import { readIncludes } from '../project/includes';
import { loadSdkMetaIndex } from '../project/metainfo';
import { loadNexacroProject } from '../project/xprj';
import { formatCode } from './format';
import { getEditorSettings, getMetaCacheDir, pickProjectRoot, resolveInstall } from './setup';
import { symbolPosition } from './symbolPosition';

const SELECTOR = { language: 'xjs', scheme: 'file' };
const KINDS: Record<ScriptOption['type'], vscode.CompletionItemKind> = {
	function: vscode.CompletionItemKind.Function, method: vscode.CompletionItemKind.Method, property: vscode.CompletionItemKind.Property,
	variable: vscode.CompletionItemKind.Variable, class: vscode.CompletionItemKind.Class, enum: vscode.CompletionItemKind.EnumMember,
};

/** 문서 안의 Script와 그 안에서의 커서 자리 */
interface Place { block: ScriptBlock; pos: number; toDocument(from: number, to: number): vscode.Range }

function scriptPlace(doc: vscode.TextDocument, position: vscode.Position): Place | undefined {
	const text = doc.getText();
	const block = extractScriptBlock(text);
	const offset = doc.offsetAt(position);
	if (!block || block.readonlyReason || offset < block.contentStart || offset > block.contentEnd) {
		return undefined;
	}
	const at = (pos: number) => doc.positionAt(scriptOffsetToXml(text, block, pos));
	return { block, pos: xmlOffsetToScript(text, block, offset), toDocument: (from, to) => new vscode.Range(at(from), at(to)) };
}

/** `.xjs`에서 쓸 수 있는 이름. 문서마다 기억하고, include를 고치거나 관련 파일을 저장하면 다시 읽는다 */
class ScopeCache implements vscode.Disposable {
	private readonly scopes = new Map<string, { includes: string; scope: Promise<ScriptScope> }>();
	private readonly listeners: vscode.Disposable;

	constructor(private readonly context: vscode.ExtensionContext) {
		this.listeners = vscode.Disposable.from(
			vscode.workspace.onDidSaveTextDocument(doc => /\.(?:js|xjs|xadl|xml|xprj)$/i.test(doc.uri.path) && this.scopes.clear()),
			vscode.workspace.onDidCloseTextDocument(doc => this.scopes.delete(doc.uri.toString())),
			vscode.workspace.onDidChangeConfiguration(event => event.affectsConfiguration('for-nexacro-n') && this.scopes.clear()),
		);
	}

	get(doc: vscode.TextDocument, script: string): Promise<ScriptScope> {
		const key = doc.uri.toString();
		const includes = preprocessXscript(script).includes.map(({ specifier }) => specifier).join('\n');
		let cached = this.scopes.get(key);
		if (cached?.includes !== includes) {
			cached = { includes, scope: this.read(doc.uri, script).catch(() => ({ includes: [] })) };
			this.scopes.set(key, cached);
		}
		return cached.scope;
	}

	private async read(uri: vscode.Uri, script: string): Promise<ScriptScope> {
		// 입력 중에 부르므로 프로젝트를 고르는 창은 띄우지 않는다
		const root = await pickProjectRoot(this.context, uri.fsPath, false);
		const project = root && await loadNexacroProject(root.xprjPath);
		const { sdk } = await resolveInstall(this.context, uri, project?.sdkVersion);
		const [includes, common, meta] = await Promise.all([
			readIncludes(project, script),
			project ? loadCommonScripts(project, sdk?.nexacrolibPath) : [],
			sdk && loadSdkMetaIndex({
				sdkPath: sdk.sdkPath, language: getEditorSettings(uri).metaLanguage, moduleUrls: project?.modules, cacheDir: getMetaCacheDir(this.context),
			}).then(({ index }) => index, () => undefined),
		]);
		return { meta, includes: withCommonSymbols(includes, common) };
	}

	dispose(): void {
		this.listeners.dispose();
	}
}

function markdown(title: string, body: string, args: readonly MetaArgument[] = []): vscode.MarkdownString {
	const text = new vscode.MarkdownString().appendCodeblock(title, 'typescript').appendText(body);
	for (const { name, type, description } of args) {
		text.appendMarkdown('\n\n').appendText(`${name}${type ? ` (${type})` : ''}: ${description}`);
	}
	return text;
}

/** `.xjs` 텍스트 편집기의 자동완성, 호버, 인자 도움말, 함수 이동, 기호 목록, 포맷. 해석 규칙은 Script 탭과 같다 */
export function registerXjsLanguage(context: vscode.ExtensionContext): void {
	const scopes = new ScopeCache(context);
	context.subscriptions.push(
		scopes,
		vscode.languages.registerCompletionItemProvider(SELECTOR, {
			async provideCompletionItems(doc, position, _token, { triggerKind }) {
				const place = scriptPlace(doc, position);
				const found = place && scriptCompletions(place.block.text, place.pos, await scopes.get(doc, place.block.text), triggerKind === vscode.CompletionTriggerKind.Invoke);
				return found?.options.map(({ label, type, detail, info, boost = 0 }) => {
					const item = new vscode.CompletionItem(label, KINDS[type]);
					item.detail = detail;
					item.documentation = info;
					// 화면의 목록과 같은 순서
					item.sortText = String(100 - boost).padStart(3, '0') + label;
					item.range = place!.toDocument(found.from, place!.pos);
					return item;
				});
			},
		}, '.'),
		vscode.languages.registerHoverProvider(SELECTOR, {
			async provideHover(doc, position) {
				const place = scriptPlace(doc, position);
				const help = place && scriptHover(place.block.text, place.pos, await scopes.get(doc, place.block.text));
				return help && new vscode.Hover(markdown(help.title, help.body, help.args), place.toDocument(help.from, help.to));
			},
		}),
		vscode.languages.registerSignatureHelpProvider(SELECTOR, {
			async provideSignatureHelp(doc, position) {
				const place = scriptPlace(doc, position);
				const info = place && scriptSignature(place.block.text, place.pos, await scopes.get(doc, place.block.text));
				if (!info) {
					return undefined;
				}
				const help = new vscode.SignatureHelp();
				const signature = new vscode.SignatureInformation(info.label, info.doc);
				signature.parameters = info.params.map((range, index) => new vscode.ParameterInformation(range, index === info.active ? info.paramDoc : undefined));
				help.signatures = [signature];
				help.activeSignature = 0;
				help.activeParameter = info.active ?? 0;
				return help;
			},
		}, '(', ','),
		vscode.languages.registerDefinitionProvider(SELECTOR, {
			async provideDefinition(doc, position) {
				const place = scriptPlace(doc, position);
				const range = doc.getWordRangeAtPosition(position, /[\p{L}\w$]+/u);
				if (!place || !range || !isCode(place.block.text, place.pos)) {
					return undefined;
				}
				const before = doc.lineAt(range.start.line).text.slice(0, range.start.character);
				const onForm = /(?:^|[^.\w$])this\.$/.test(before);
				if (!onForm && before.endsWith('.')) {
					return undefined;
				}
				const found = findFunction(place.block.text, doc.getText(range), await scopes.get(doc, place.block.text), onForm);
				if (!found) {
					return undefined;
				}
				if (!found.file?.resolvedPath) {
					return new vscode.Location(doc.uri, symbolPosition(doc, found.symbol.line));
				}
				const target = await vscode.workspace.openTextDocument(found.file.resolvedPath);
				return new vscode.Location(target.uri, symbolPosition(target, found.symbol.line));
			},
		}),
		vscode.languages.registerDocumentSymbolProvider(SELECTOR, {
			provideDocumentSymbols(doc) {
				const text = doc.getText();
				const block = extractScriptBlock(text);
				return !block || block.readonlyReason ? [] : extractSymbols(block.text, 'js').map(({ name, from, to }) => {
					const range = new vscode.Range(doc.positionAt(scriptOffsetToXml(text, block, from)), doc.positionAt(scriptOffsetToXml(text, block, to)));
					return new vscode.DocumentSymbol(name, '', vscode.SymbolKind.Function, range, range);
				});
			},
		}),
		vscode.languages.registerDocumentFormattingEditProvider(SELECTOR, {
			async provideDocumentFormattingEdits(doc, options, token) {
				const { version } = doc;
				const text = doc.getText();
				const block = extractScriptBlock(text);
				if (!block || block.readonlyReason) {
					return [];
				}
				try {
					const { edit, error } = planScriptEdit(text, await formatCode(block.text, undefined, options));
					if (doc.version !== version || token.isCancellationRequested) {
						return [];
					}
					if (error) {
						throw new Error(error);
					}
					return !edit || applyPlans(text, [edit]) === text ? []
						: [vscode.TextEdit.replace(new vscode.Range(doc.positionAt(edit.start), doc.positionAt(edit.end)), edit.text)];
				} catch (error) {
					void vscode.window.showWarningMessage(error instanceof Error ? error.message : '포맷하지 못했습니다.');
					return [];
				}
			},
		}),
	);
}
