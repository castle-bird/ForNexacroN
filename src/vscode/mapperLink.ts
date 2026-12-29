// Mapper 인터페이스 ↔ MyBatis 매퍼 XML. Java·MyBatis 확장 없이 작업 영역과 backendRoots의 파일에서 찾는다
import path from 'node:path';
import * as vscode from 'vscode';
import {
	isLikelyJavaMapper, javaHitAt, javaPlace, lineColAt, parseJavaMapper, parseXmlMapper, xmlHitAt, xmlPlace,
	type MapperHit, type MapperLinkMark, type Named,
} from '../core/mapperLink';
import { mapLimit } from '../project/mapLimit';
import { FileIndex, pathKey } from '../project/backendFiles';
import { backendFiles, onDidChangeBackendFile, readBackendText } from './backendFiles';

const OPEN_COMMAND = 'for-nexacro-n.openMapperTarget';

interface Target {
	uri: vscode.Uri;
	range: vscode.Range;
}

const isXml = (file: string) => file.toLowerCase().endsWith('.xml');
const namespaceOf = (text: string) => text.includes('<mapper') ? parseXmlMapper(text)?.namespace.name ?? '' : '';
const namespaces = new FileIndex(async file => isXml(file)
	? namespaceOf(new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.file(file)))) : '');
onDidChangeBackendFile(file => namespaces.invalidate(file));

const extensionOf = (doc: vscode.TextDocument) => path.extname(doc.uri.path).toLowerCase();

async function mapperXmls(fqcn: string): Promise<string[]> {
	const list = await backendFiles();
	const found = await namespaces.find(list, namespace => namespace === fqcn);
	// 저장 안 한 편집은 디스크 색인보다 앞선다
	const edited = new Map(vscode.workspace.textDocuments
		.filter(doc => doc.isDirty && doc.uri.scheme === 'file' && isXml(doc.uri.fsPath))
		.map(doc => [pathKey(doc.uri.fsPath), namespaceOf(doc.getText()) === fqcn]));
	return edited.size ? [
		...found.filter(file => edited.get(pathKey(file)) !== false),
		...list.filter(file => isXml(file) && edited.get(pathKey(file)) && !found.includes(file)),
	] : found;
}

async function mapperJavas(fqcn: string): Promise<string[]> {
	const name = `${fqcn.slice(fqcn.lastIndexOf('.') + 1)}.java`;
	const files = (await backendFiles()).filter(file => path.basename(file) === name);
	const texts = await mapLimit(files, 32, file => readBackendText(file).catch(() => ''));
	return files.filter((_, index) => parseJavaMapper(texts[index])?.fqcn === fqcn);
}

function rangeOf(text: string, named: Named): vscode.Range {
	const start = lineColAt(text, named.at);
	const end = lineColAt(text, named.at + named.name.length);
	return new vscode.Range(start.line, start.ch, end.line, end.ch);
}

/** 파일들에서 원하는 이름의 자리를 찾는다 */
async function places(files: string[], pick: (text: string) => Named | undefined): Promise<Target[]> {
	return (await mapLimit(files, 32, async file => {
		const text = await readBackendText(file).catch(() => '');
		const named = pick(text);
		return named && { uri: vscode.Uri.file(file), range: rangeOf(text, named) };
	})).filter(target => target !== undefined);
}

/** 이름 자리(메서드·인터페이스 이름, 문 id·namespace)가 아니거나 반대쪽을 못 찾으면 undefined */
export async function mapperDefinition(
	doc: vscode.TextDocument,
	position: vscode.Position,
): Promise<{ origin: vscode.Range; targets: Target[] } | undefined> {
	const text = doc.getText();
	const offset = doc.offsetAt(position);
	const extension = extensionOf(doc);
	let hit: MapperHit | undefined;
	let targets: Target[] = [];
	if (extension === '.java') {
		hit = javaHitAt(text, offset);
		const id = hit?.target.id;
		targets = hit ? await places(await mapperXmls(hit.target.fqcn), xml => {
			const mapper = parseXmlMapper(xml);
			return mapper && xmlPlace(mapper, id);
		}) : [];
	} else if (extension === '.xml' && text.includes('<mapper')) {
		hit = xmlHitAt(text, offset);
		const id = hit?.target.id;
		targets = hit ? await places(await mapperJavas(hit.target.fqcn), java => {
			const mapper = parseJavaMapper(java);
			return mapper && javaPlace(mapper, id);
		}) : [];
	}
	return hit && targets.length ? { origin: rangeOf(text, hit.origin), targets } : undefined;
}

/** 문서에서 반대쪽 대상이 실제로 있는 모든 이름 자리 */
async function resolveLinks(doc: vscode.TextDocument): Promise<Array<MapperLinkMark & { target: Target }>> {
	const text = doc.getText();
	const extension = extensionOf(doc);
	let self: { type: Named; members: Named[] };
	let direction: 'xml' | 'java';
	let files: string[];
	if (extension === '.java' && isLikelyJavaMapper(text, path.basename(doc.uri.fsPath))) {
		const mapper = parseJavaMapper(text)!;
		self = { type: mapper.type, members: mapper.methods };
		direction = 'xml';
		files = await mapperXmls(mapper.fqcn);
	} else {
		const mapper = extension === '.xml' && text.includes('<mapper') ? parseXmlMapper(text) : undefined;
		if (!mapper) {
			return [];
		}
		self = { type: mapper.namespace, members: mapper.statements };
		direction = 'java';
		files = await mapperJavas(mapper.namespace.name);
	}
	let type: Target | undefined;
	const members = new Map<string, Target>();
	for (const file of files) {
		const other = await readBackendText(file).catch(() => '');
		const uri = vscode.Uri.file(file);
		const xml = direction === 'xml' ? parseXmlMapper(other) : undefined;
		const java = direction === 'java' ? parseJavaMapper(other) : undefined;
		const head = xml?.namespace ?? java?.type;
		type ??= head && { uri, range: rangeOf(other, head) };
		for (const named of xml?.statements ?? java?.methods ?? []) {
			if (!members.has(named.name)) {
				members.set(named.name, { uri, range: rangeOf(other, named) });
			}
		}
	}
	return [{ named: self.type, target: type }, ...self.members.map(named => ({ named, target: members.get(named.name), id: named.name }))]
		.flatMap(({ named, target, ...rest }) => {
			if (!target) {
				return [];
			}
			const { line, ch } = lineColAt(text, named.at);
			return [{ line, ch, length: named.name.length, direction, targetFile: path.basename(target.uri.fsPath), ...rest, target }];
		});
}

/** 웹뷰 연결 탭의 줄 옆 아이콘 목록 */
export async function mapperLinksOf(doc: vscode.TextDocument): Promise<MapperLinkMark[]> {
	return (await resolveLinks(doc)).map(({ target: _, ...mark }) => mark);
}

/** VS Code 편집기의 정의로 이동과 CodeLens */
export function registerMapperLink(context: vscode.ExtensionContext): void {
	const selector: vscode.DocumentSelector = [{ scheme: 'file', pattern: '**/*.java' }, { scheme: 'file', pattern: '**/*.xml' }];
	const lensChanged = new vscode.EventEmitter<void>();
	context.subscriptions.push(
		lensChanged,
		vscode.commands.registerCommand(OPEN_COMMAND, async (uri: vscode.Uri, range: vscode.Range) => {
			await vscode.window.showTextDocument(uri, { selection: range });
		}),
		vscode.languages.registerDefinitionProvider(selector, {
			async provideDefinition(doc, position) {
				const found = await mapperDefinition(doc, position);
				return found?.targets.map(({ uri, range }): vscode.LocationLink => ({
					originSelectionRange: found.origin, targetUri: uri, targetRange: range, targetSelectionRange: range,
				}));
			},
		}),
		vscode.languages.registerCodeLensProvider(selector, {
			onDidChangeCodeLenses: lensChanged.event,
			async provideCodeLenses(doc) {
				return (await resolveLinks(doc)).map(({ line, ch, length, direction, targetFile, target }) => new vscode.CodeLens(
					new vscode.Range(line, ch, line, ch + length),
					{
						title: `$(arrow-${direction === 'xml' ? 'right' : 'left'}) ${targetFile}`,
						tooltip: direction === 'xml' ? '매퍼 XML로 이동합니다.' : 'Mapper 인터페이스로 이동합니다.',
						command: OPEN_COMMAND,
						arguments: [target.uri, target.range],
					},
				));
			},
		}),
		vscode.workspace.onDidSaveTextDocument(doc => {
			if (['.java', '.xml'].includes(extensionOf(doc))) {
				lensChanged.fire();
			}
		}),
	);
}
