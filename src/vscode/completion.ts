// From ForWebsquare5 v1.32.4 (src/vscode/completion.ts).
// VS Code에 설치된 언어 확장(Java 언어 서버, XML 등)의 결과를 연결 탭 편집기 모양으로 바꾼다
import path from 'node:path';
import * as vscode from 'vscode';
import type { LinkToExtension, LinkToWebview, RemoteCompletions, RemoteDiagnostic, RemoteEdit, TextSpan } from '../core/links';
import { isMapperXml } from '../core/mapperFormat';
import { toLf } from '../core/mergeText';
import type { SignatureInfo } from '../core/protocol';
import { inSqlComment } from '../core/sqlCompletion';
import { missingImports } from './javaImports';
import { mapperDefinition } from './mapperLink';

const K = vscode.CompletionItemKind;
/** CodeMirror 아이콘 종류로. 없는 종류는 기본 아이콘 */
const TYPES = new Map<vscode.CompletionItemKind, string>([
	[K.Method, 'method'], [K.Function, 'function'], [K.Constructor, 'method'], [K.Field, 'field'], [K.Property, 'property'],
	[K.Variable, 'variable'], [K.Class, 'class'], [K.Struct, 'class'], [K.Interface, 'interface'], [K.Module, 'namespace'],
	[K.Enum, 'enum'], [K.EnumMember, 'constant'], [K.Constant, 'constant'], [K.Keyword, 'keyword'], [K.TypeParameter, 'type'],
	[K.Snippet, 'snippet'], [K.Text, 'text'], [K.Value, 'constant'], [K.Unit, 'constant'],
]);
const SEVERITY = {
	[vscode.DiagnosticSeverity.Error]: 'error', [vscode.DiagnosticSeverity.Warning]: 'warning',
	[vscode.DiagnosticSeverity.Information]: 'info', [vscode.DiagnosticSeverity.Hint]: 'hint',
} as const;

/** 결과가 아주 많아도 웹뷰로는 이만큼만 언어 서버가 정한 순서대로 보낸다 */
const MAX_ITEMS = 500;
/** 앞쪽 항목은 VS Code가 미리 풀어 둔다(설명, 자동 import 같은 추가 편집) */
const RESOLVE = 20;

export const spanOf = ({ start, end }: vscode.Range): TextSpan => ({ line: start.line, ch: start.character, endLine: end.line, endCh: end.character });
const toEdit = (edit: vscode.TextEdit): RemoteEdit => ({ ...spanOf(edit.range), insert: toLf(edit.newText) });
const labelOf = (item: vscode.CompletionItem) => typeof item.label === 'string' ? item.label : item.label.label;
const markdown = (doc: string | vscode.MarkdownString | undefined) => typeof doc === 'string' ? doc : doc?.value;

type LinkQuery = Extract<LinkToExtension, { type: 'linkComplete' | 'linkHover' | 'linkSignature' | 'linkAddImports' }>;

/** 읽기만 하는 조회. 실패하거나 웹뷰가 본 버전이 아니면(doc 없음) 빈 결과로 답해 웹뷰가 기다리지 않게 한다 */
export function answerQuery(msg: LinkQuery, docAt: () => Promise<vscode.TextDocument | undefined>, post: (msg: LinkToWebview) => void): void {
	const { id } = msg;
	const ask = <T>(query: (doc: vscode.TextDocument) => Promise<T>) => docAt().then(doc => doc && query(doc)).catch(() => undefined);
	switch (msg.type) {
		case 'linkComplete': {
			// 목록은 풀지 않고 바로 보내고, 앞쪽 항목을 푼 결과(Java는 1초쯤)는 같은 때 물어 따로 보낸다
			const list = (resolve: number) => ask(doc => remoteCompletions(doc, new vscode.Position(msg.line, msg.ch), msg.trigger, resolve));
			void list(0).then(result => post({ type: 'linkCompletions', id, result }));
			void list(RESOLVE).then(result => post({
				type: 'linkCompletionDetails', id, items: result?.items.slice(0, RESOLVE).map(({ label, info, edits }) => ({ label, info, edits })) ?? [],
			}));
			break;
		}
		case 'linkHover':
			void ask(doc => remoteHover(doc, new vscode.Position(msg.line, msg.ch))).then(text => post({ type: 'linkHoverResult', id, text }));
			break;
		case 'linkSignature':
			void ask(doc => remoteSignature(doc, new vscode.Position(msg.line, msg.ch), msg.trigger)).then(signature => post({ type: 'linkSignatureResult', id, signature }));
			break;
		case 'linkAddImports':
			void ask(missingImports).then(edit => post({ type: 'linkImports', id, edit }));
			break;
	}
}

/** 언어 확장들의 hover 결과를 마크다운 하나로. 여럿이면 구분선으로 나눈다 */
async function remoteHover(doc: vscode.TextDocument, position: vscode.Position): Promise<string | undefined> {
	const hovers = await vscode.commands.executeCommand<vscode.Hover[] | undefined>('vscode.executeHoverProvider', doc.uri, position);
	const parts = hovers?.flatMap(hover => hover.contents.map(content => typeof content === 'string' ? content
		: 'language' in content ? `\`\`\`${content.language}\n${content.value}\n\`\`\`` : content.value)).filter(text => text.trim()) ?? [];
	return parts.length ? parts.join('\n\n---\n\n') : undefined;
}

/** 지금 고른 함수 모양 하나. 파라미터 이름이 글자로 오면 label 안 자리로 바꾼다 */
async function remoteSignature(doc: vscode.TextDocument, position: vscode.Position, trigger?: string): Promise<SignatureInfo | undefined> {
	const help = await vscode.commands.executeCommand<vscode.SignatureHelp | undefined>('vscode.executeSignatureHelpProvider', doc.uri, position, trigger);
	const index = Math.min(help?.activeSignature ?? 0, (help?.signatures.length ?? 1) - 1);
	const signature = help?.signatures[index];
	if (!signature) {
		return undefined;
	}
	let from = 0;
	const params = signature.parameters.map(({ label }): [number, number] => {
		if (typeof label !== 'string') {
			return label;
		}
		const at = signature.label.indexOf(label, from);
		from = at < 0 ? from : at + label.length;
		return at < 0 ? [0, 0] : [at, at + label.length];
	});
	const active = signature.activeParameter ?? help.activeParameter;
	return {
		label: signature.label, params, index: index + 1, count: help.signatures.length,
		...active !== undefined && active < params.length && { active, paramDoc: markdown(signature.parameters[active].documentation) },
		doc: markdown(signature.documentation),
	};
}

async function remoteCompletions(doc: vscode.TextDocument, position: vscode.Position, trigger: string | undefined, resolve: number): Promise<RemoteCompletions | undefined> {
	const own = doc.getText();
	const isXml = doc.languageId === 'xml';
	const isMapper = isXml && isMapperXml(own);
	if (isMapper && inSqlComment(own, doc.offsetAt(position))) {
		return undefined;
	}
	const list = await vscode.commands.executeCommand<vscode.CompletionList | undefined>('vscode.executeCompletionItemProvider', doc.uri, position, trigger, resolve);
	// VS Code 단어 자동완성(종류 Text)은 같은 언어로 열린 다른 문서의 단어도 준다. 이 파일에 있는 단어만 남긴다
	const items = list?.items.filter(item => item.kind !== K.Text || own.includes(labelOf(item))) ?? [];
	if (!list || !items.length) {
		return undefined;
	}
	// 설명 없는 태그 넣기(XML 확장의 where 등)가 이름이 같은 SQL 키워드와 구분되게 한다
	const tagDetail = isMapper ? 'MyBatis 태그' : isXml ? 'XML 태그' : undefined;
	const first = items[0].range;
	const start = first && ('inserting' in first ? first.inserting : first).start;
	return {
		from: start && { line: start.line, ch: start.character },
		incomplete: list.isIncomplete,
		items: items.slice(0, MAX_ITEMS).map(item => {
			const label = labelOf(item);
			const details = typeof item.label === 'string' ? undefined : item.label;
			const insert = item.insertText ?? label;
			const inserted = toLf(typeof insert === 'string' ? insert : insert.value);
			return {
				label: item.filterText ?? label,
				display: label + (details?.detail ?? ''),
				type: item.kind === undefined ? undefined : TYPES.get(item.kind),
				detail: details?.description ?? item.detail ?? (inserted.startsWith('<') ? tagDetail : undefined),
				info: markdown(item.documentation),
				insert: inserted,
				snippet: typeof insert !== 'string',
				sort: item.sortText,
				edits: item.additionalTextEdits?.map(toEdit),
			};
		}),
	};
}

/** VS Code 문제 탭과 같은 문제 */
export const remoteDiagnostics = (uri: vscode.Uri): RemoteDiagnostic[] => vscode.languages.getDiagnostics(uri)
	.map(({ range, severity, message, source }) => ({ ...spanOf(range), severity: SEVERITY[severity], message, source }));

interface Place { uri: vscode.Uri; range: vscode.Range }

/** 언어 확장이 준 첫 정의 위치. 링크 형식이면 이름 자리(targetSelectionRange) */
async function remoteDefinition(doc: vscode.TextDocument, position: vscode.Position): Promise<Place | undefined> {
	const found = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[] | undefined>('vscode.executeDefinitionProvider', doc.uri, position);
	const first = found?.[0];
	return first && ('targetUri' in first ? { uri: first.targetUri, range: first.targetSelectionRange ?? first.targetRange } : first);
}

/**
 * 정의 위치. 찾지 못하면 undefined, 사용자가 고르지 않고 닫았으면 null.
 * Mapper ↔ 매퍼 XML을 언어 확장보다 먼저 찾는다(Java 확장은 메서드 선언에서 자기 자리를 돌려준다)
 */
export async function findDefinition(doc: vscode.TextDocument, position: vscode.Position, isLinked: (uri: vscode.Uri) => boolean): Promise<Place | null | undefined> {
	const targets = (await mapperDefinition(doc, position))?.targets ?? [];
	if (!targets.length) {
		return remoteDefinition(doc, position);
	}
	// DB마다 매퍼 XML이 따로 있으면 namespace가 같은 파일이 여럿이다
	const linked = targets.find(target => isLinked(target.uri)) ?? (targets.length === 1 ? targets[0] : undefined);
	return linked ?? (await vscode.window.showQuickPick(
		targets.map(target => ({ label: path.basename(target.uri.fsPath), description: vscode.workspace.asRelativePath(target.uri), target })),
		{ placeHolder: '열 파일을 선택해 주세요.' }))?.target ?? null;
}
