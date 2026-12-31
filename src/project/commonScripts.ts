import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { commonSymbols } from '../core/commonSymbols';
import { ParsedScripts } from '../core/jsAst';
import type { IncludedScriptInfo, ScriptSymbolInfo } from '../core/protocol';
import { findTransactionWrappers, type TransactionWrapper } from '../core/wrappers';
import { extractScriptBlock, stripBom } from '../core/xfdl';
import { skipSource } from './deploy';
import { scanTree } from './fileTree';
import { mapLimit } from './mapLimit';
import { isWithinDir, reverseServiceUri, type NexacroProject } from './xprj';

/** 공통 스크립트 하나에서 찾은 것 */
export interface CommonFile {
	file: string;
	/** 서비스 주소. 서비스 폴더 밖이면 프로젝트 기준 경로 */
	specifier: string;
	/** this.transaction()을 대신 부르는 함수 */
	wrappers: TransactionWrapper[];
	/** include하지 않아도 부를 수 있는 함수 */
	symbols: ScriptSymbolInfo[];
}

/** 빌드 결과(`a.xfdl.js`)와 축소 번들은 뺀다 */
const isCommon = (name: string) => /\.(?:js|xjs|xadl)$/i.test(name) && !/\.(?:xfdl|xjs|xadl|xml|min)\.js$/i.test(name);

/** 앱이 불러올 수 있는 스크립트와 수정 표시: 프로젝트와 바깥 서비스 폴더의 `.js`·`.xjs`·`.xadl`, 등록한 모듈의 `.js` */
async function scanScripts(project: NexacroProject, nexacrolibPath?: string): Promise<Map<string, string>> {
	const found = new Map<string, string>();
	const scan = async (root: string, subdir = true) => {
		// 없는 폴더를 가리키는 서비스는 건너뛴다
		for (const [relative, stamp] of await scanTree(root, skipSource, isCommon).catch(() => new Map<string, string>())) {
			if (subdir || !relative.includes(path.sep)) { found.set(path.join(root, relative), stamp); }
		}
	};
	await scan(project.rootDir);
	for (const { resolvedDir, includeSubdir } of project.services.values()) {
		const outside = resolvedDir && path.relative(project.rootDir, resolvedDir) && !isWithinDir(project.rootDir, resolvedDir);
		// 프로젝트를 품은 상위 폴더는 어디까지 넓은지 알 수 없어 훑지 않는다
		if (outside && !isWithinDir(resolvedDir, project.rootDir)) { await scan(resolvedDir, includeSubdir); }
	}
	for (const library of [path.join(project.rootDir, 'nexacrolib'), nexacrolibPath]) {
		for (const url of library ? project.modules : []) {
			const manifest = path.resolve(library!, 'component', url);
			try {
				const { scripts, objInfo } = JSON.parse(stripBom(await readFile(manifest, 'utf8'))) as { scripts?: string[]; objInfo?: string[] };
				// 컴포넌트를 담은 모듈은 엔진이라 크기만 하고 공통 함수가 없다
				if (objInfo?.length) { continue; }
				for (const script of scripts ?? []) {
					const file = path.resolve(path.dirname(manifest), script);
					const { size, mtimeMs } = await stat(file);
					found.set(file, `${size}:${mtimeMs}`);
				}
			} catch {
				// 다른 설치본에만 있는 모듈
			}
		}
	}
	return found;
}

const cache = new Map<string, { stamp: string; files: Promise<CommonFile[]> }>();

async function readFiles(project: NexacroProject, files: readonly string[]): Promise<CommonFile[]> {
	const isJs = (file: string) => /\.js$/i.test(file);
	const texts = await mapLimit(files, 32, async file => {
		const text = stripBom(await readFile(file, 'utf8').catch(() => ''));
		return isJs(file) ? text : extractScriptBlock(text)?.text ?? '';
	});
	const scripts = new ParsedScripts(texts, () => new Promise(resolve => setImmediate(resolve)));
	const wrappers = await findTransactionWrappers(scripts);
	const found: CommonFile[] = [];
	for (const [index, file] of files.entries()) {
		const text = texts[index];
		const symbols = isJs(file) || /\.prototype\b/.test(text) ? commonSymbols(await scripts.ast(index), text, isJs(file)) : [];
		if (wrappers[index].length || symbols.length) {
			const specifier = reverseServiceUri(project, file) ?? path.relative(project.rootDir, file).replaceAll(path.sep, '/');
			// include는 실제 경로로 찾으므로 정션이나 짧은 경로로 연 폴더도 같게 맞춘다
			found.push({ file: await realpath(file).catch(() => file), specifier, wrappers: wrappers[index], symbols });
		}
	}
	return found;
}

/** 프로젝트의 공통 스크립트. 여러 화면이 같이 열려도 바뀐 파일이 없으면 다시 읽지 않는다 */
export async function loadCommonScripts(project: NexacroProject, nexacrolibPath?: string): Promise<CommonFile[]> {
	const scripts = await scanScripts(project, nexacrolibPath);
	const files = [...scripts.keys()].sort((a, b) => a.localeCompare(b));
	const stamp = files.map(file => file + scripts.get(file)).join('\0');
	let cached = cache.get(project.xprjPath);
	if (cached?.stamp !== stamp) {
		cached = { stamp, files: readFiles(project, files) };
		cache.set(project.xprjPath, cached);
	}
	return cached.files;
}

/** 화면에서 쓸 공통 함수. 이름이 같으면 화면이 include한 파일의 것을 쓴다 */
export function chooseWrappers(files: readonly CommonFile[], includes: readonly IncludedScriptInfo[]): TransactionWrapper[] {
	const own = ({ file }: CommonFile) => includes.some(({ resolvedPath }) => resolvedPath === file);
	const wrappers = new Map<string, TransactionWrapper>();
	for (const item of [...files.filter(own), ...files.filter(file => !own(file))].flatMap(file => file.wrappers)) {
		if (!wrappers.has(item.name)) { wrappers.set(item.name, item); }
	}
	return [...wrappers.values()];
}

/** include한 파일 뒤에, include하지 않아도 부를 수 있는 함수의 파일을 잇는다 */
export function withCommonSymbols(includes: readonly IncludedScriptInfo[], files: readonly CommonFile[]): IncludedScriptInfo[] {
	const common = new Map(files.filter(({ symbols }) => symbols.length).map(item => [item.file, item]));
	const merged = includes.map(item => {
		const extra = item.resolvedPath && common.get(item.resolvedPath);
		if (!extra) { return item; }
		common.delete(extra.file);
		return { ...item, symbols: [...item.symbols, ...extra.symbols.filter(({ name }) => !item.symbols.some(symbol => symbol.name === name))] };
	});
	return [...merged, ...[...common.values()].map(({ file, specifier, symbols }) => ({ specifier, resolvedPath: file, symbols }))];
}
