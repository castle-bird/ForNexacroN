import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { findTransactionWrappers, type TransactionWrapper } from '../core/wrappers';
import { extractScriptBlock, stripBom } from '../core/xfdl';
import { skipSource } from './deploy';
import { scanTree } from './fileTree';
import { mapLimit } from './mapLimit';
import { isWithinDir, type NexacroProject } from './xprj';

interface CommonFile { file: string; wrappers: TransactionWrapper[] }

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
				const { scripts } = JSON.parse(stripBom(await readFile(manifest, 'utf8'))) as { scripts?: string[] };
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

async function readFiles(files: readonly string[]): Promise<CommonFile[]> {
	const sources = await mapLimit(files, 32, async file => {
		const text = stripBom(await readFile(file, 'utf8').catch(() => ''));
		return /\.js$/i.test(file) ? text : extractScriptBlock(text)?.text ?? '';
	});
	const found = await findTransactionWrappers(sources, () => new Promise(resolve => setImmediate(resolve)));
	return found.map((wrappers, index) => ({ file: files[index], wrappers })).filter(({ wrappers }) => wrappers.length);
}

/** 화면에서 쓸, this.transaction()을 대신 부르는 공통 함수. 이름이 같으면 화면이 include한 파일의 것을 쓴다 */
export async function projectWrappers(project: NexacroProject, nexacrolibPath: string | undefined, included: readonly string[]): Promise<TransactionWrapper[]> {
	const scripts = await scanScripts(project, nexacrolibPath);
	const files = [...scripts.keys()].sort((a, b) => a.localeCompare(b));
	const stamp = files.map(file => file + scripts.get(file)).join('\0');
	// 여러 화면이 같이 열려도 바뀐 파일이 없으면 다시 읽지 않는다
	let cached = cache.get(project.xprjPath);
	if (cached?.stamp !== stamp) {
		cached = { stamp, files: readFiles(files) };
		cache.set(project.xprjPath, cached);
	}
	const found = await cached.files;
	const own = (item: CommonFile) => included.includes(item.file);
	const wrappers = new Map<string, TransactionWrapper>();
	for (const item of [...found.filter(own), ...found.filter(file => !own(file))].flatMap(file => file.wrappers)) {
		if (!wrappers.has(item.name)) { wrappers.set(item.name, item); }
	}
	return [...wrappers.values()];
}
