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
/** 지금까지 읽은 매퍼 XML의 namespace(pathKey → namespace). 이름이 Mapper로 끝나지 않는 인터페이스도 알아보는 데 쓴다 */
const known = new Map<string, string>();
const namespaces = new FileIndex(async file => {
	const namespace = isXml(file) ? namespaceOf(new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.file(file)))) : '';
	if (namespace) {
		known.set(pathKey(file), namespace);
	} else {
		known.delete(pathKey(file));
	}
	return namespace;
});
onDidChangeBackendFile(file => namespaces.invalidate(file));
const hasCachedNamespace = (fqcn: string) => [...known.values()].includes(fqcn);

const extensionOf = (doc: vscode.TextDocument) => path.extname(doc.uri.path).toLowerCase();
const isMapperFile = (doc: vscode.TextDocument) => ['.java', '.xml'].includes(extensionOf(doc));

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

const isMapperInterface = (doc: vscode.TextDocument, fqcn: string) =>
	hasCachedNamespace(fqcn) || isLikelyJavaMapper(doc.getText(), path.basename(doc.uri.fsPath));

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

/**
 * 이름 자리(메서드·인터페이스 이름, 문 id·namespace)가 아니거나 반대쪽을 못 찾으면 undefined.
 * likelyOnly면 Mapper로 보이지 않는 Java 인터페이스는 매퍼 XML을 찾지 않는다
 */
export async function mapperDefinition(
	doc: vscode.TextDocument,
	position: vscode.Position,
	likelyOnly = false,
): Promise<{ origin: vscode.Range; targets: Target[]; id?: string } | undefined> {
	const text = doc.getText();
	const offset = doc.offsetAt(position);
	const extension = extensionOf(doc);
	let hit: MapperHit | undefined;
	let targets: Target[] = [];
	if (extension === '.java') {
		hit = javaHitAt(text, offset);
		if (hit && likelyOnly && !isMapperInterface(doc, hit.target.fqcn)) {
			return undefined;
		}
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
	return hit && targets.length ? { origin: rangeOf(text, hit.origin), targets, id: hit.target.id } : undefined;
}

type ResolvedLink = MapperLinkMark & { target: Target };
/**
 * 같은 문서·같은 버전을 동시에 물으면(CodeLens와 여러 화면의 연결 탭) 한 번만 계산한다.
 * 끝난 결과는 두지 않는다: 반대쪽 파일은 VS Code 밖에서도 바뀌고, 다시 계산해도 색인 덕분에 파일 한두 개만 읽는다
 */
const resolving = new Map<string, { version: number; links: Promise<ResolvedLink[]> }>();

function resolveLinks(doc: vscode.TextDocument): Promise<ResolvedLink[]> {
	const key = doc.uri.toString();
	const running = resolving.get(key);
	if (running?.version === doc.version) {
		return running.links;
	}
	const links = computeLinks(doc).finally(() => {
		if (resolving.get(key)?.links === links) {
			resolving.delete(key);
		}
	});
	resolving.set(key, { version: doc.version, links });
	return links;
}

/** 문서에서 반대쪽 대상이 실제로 있는 모든 이름 자리 */
async function computeLinks(doc: vscode.TextDocument): Promise<ResolvedLink[]> {
	const text = doc.getText();
	const extension = extensionOf(doc);
	let self: { type: Named; members: Named[] };
	let direction: 'xml' | 'java';
	let files: string[];
	const java = extension === '.java' ? parseJavaMapper(text) : undefined;
	if (java && isMapperInterface(doc, java.fqcn)) {
		self = { type: java.type, members: java.methods };
		direction = 'xml';
		files = await mapperXmls(java.fqcn);
	} else {
		const mapper = extension === '.xml' && text.includes('<mapper') ? parseXmlMapper(text) : undefined;
		if (!mapper) {
			return [];
		}
		known.set(pathKey(doc.uri.fsPath), mapper.namespace.name);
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
		const mapper = direction === 'java' ? parseJavaMapper(other) : undefined;
		const head = xml?.namespace ?? mapper?.type;
		type ??= head && { uri, range: rangeOf(other, head) };
		for (const named of xml?.statements ?? mapper?.methods ?? []) {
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

/** 명령 링크는 JSON으로 바뀌므로 문자열과 숫자만 넘긴다 */
const commandArgs = ({ uri, range: { start, end } }: Target) => [uri.toString(), start.line, start.character, end.line, end.character];
const isNumber = (value: unknown) => typeof value === 'number';

async function openTarget(uri: unknown, ...at: unknown[]): Promise<void> {
	if (typeof uri === 'string' && at.length === 4 && at.every(isNumber)) {
		const [line, ch, endLine, endCh] = at as number[];
		await vscode.window.showTextDocument(vscode.Uri.parse(uri), { selection: new vscode.Range(line, ch, endLine, endCh) });
	}
}

async function mapperHover(doc: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | undefined> {
	const found = await mapperDefinition(doc, position, true);
	if (!found) {
		return undefined;
	}
	const [target] = found.targets;
	const label = [path.basename(target.uri.fsPath), found.id].filter(Boolean).map(name => `\`${name}\``).join(' · ');
	const kind = extensionOf(doc) === '.java' ? 'MyBatis 매퍼 XML' : 'MyBatis Mapper';
	const text = new vscode.MarkdownString(`${kind}: [${label}(으)로 이동](command:${OPEN_COMMAND}?${encodeURIComponent(JSON.stringify(commandArgs(target)))}) (Ctrl+클릭)`);
	text.isTrusted = { enabledCommands: [OPEN_COMMAND] };
	return new vscode.Hover(text, found.origin);
}

async function mapperLenses(doc: vscode.TextDocument): Promise<vscode.CodeLens[]> {
	const byLine = new Map<number, ResolvedLink>();
	for (const link of await resolveLinks(doc)) {
		if (!byLine.has(link.line)) {
			byLine.set(link.line, link);
		}
	}
	return [...byLine.values()].map(({ line, ch, length, direction, targetFile, id, target }) => new vscode.CodeLens(
		new vscode.Range(line, ch, line, ch + length),
		{
			title: `$(arrow-${direction === 'xml' ? 'right' : 'left'}) ${targetFile}`,
			tooltip: `${direction === 'xml' ? '매퍼 XML로 이동' : 'Mapper 인터페이스로 이동'}: ${targetFile}${id ? ` · ${id}` : ''}`,
			command: OPEN_COMMAND,
			arguments: commandArgs(target),
		},
	));
}

/** VS Code 편집기의 정의로 이동, 마우스 올림 안내, CodeLens. 연결 탭은 links.ts가 직접 찾아 연결된 탭을 먼저 보여 준다 */
export function registerMapperLink(context: vscode.ExtensionContext): void {
	const selector: vscode.DocumentSelector = [{ scheme: 'file', pattern: '**/*.java' }, { scheme: 'file', pattern: '**/*.xml' }];
	const lensChanged = new vscode.EventEmitter<void>();
	let timer: NodeJS.Timeout | undefined;
	// 저장 전 편집도 반대쪽 편집기의 CodeLens에 바로 반영한다. 입력 중에는 멈춘 뒤 한 번만 알린다
	const changed = (doc: vscode.TextDocument, delay: number) => {
		if (isMapperFile(doc)) {
			resolving.clear();
			clearTimeout(timer);
			timer = setTimeout(() => lensChanged.fire(), delay);
		}
	};
	context.subscriptions.push(
		lensChanged,
		{ dispose: () => clearTimeout(timer) },
		vscode.commands.registerCommand(OPEN_COMMAND, openTarget),
		vscode.languages.registerDefinitionProvider(selector, {
			async provideDefinition(doc, position) {
				const found = await mapperDefinition(doc, position);
				return found?.targets.map(({ uri, range }): vscode.LocationLink => ({
					originSelectionRange: found.origin, targetUri: uri, targetRange: range, targetSelectionRange: range,
				}));
			},
		}),
		vscode.languages.registerHoverProvider(selector, { provideHover: mapperHover }),
		vscode.languages.registerCodeLensProvider(selector, { onDidChangeCodeLenses: lensChanged.event, provideCodeLenses: mapperLenses }),
		vscode.workspace.onDidChangeTextDocument(({ document }) => changed(document, 300)),
		vscode.workspace.onDidSaveTextDocument(doc => changed(doc, 0)),
	);
}
