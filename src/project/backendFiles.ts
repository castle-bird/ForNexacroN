import { readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { LINK_EXTS } from '../core/links';
import { isWithinDir } from './xprj';

const SKIP_DIRS = new Set(['node_modules', 'nexacrolib']);
/** 복사된 매퍼 XML이 원본과 함께 잡히지 않게 한다 */
const OUTPUT_DIRS = new Set(['target', 'build', 'bin', 'out', 'dist']);
/** 이 아래의 `build`·`bin` 등은 산출물이 아니라 Java 패키지 이름이다 */
const SOURCE_ROOT = /(?:^|[\\/])src[\\/][^\\/]+[\\/](?:java|resources)(?:[\\/]|$)/i;
/** nexacrodeploy·Studio가 만든 출력 폴더의 표식 */
const GENERATED = /(?:\.(?:xfdl|xadl|xjs)|^environment\.xml|^typedefinition\.xml)\.js$/i;
const MAX_FILES = 60_000;
const CONCURRENCY = 32;

export async function mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
	const out = new Array<R>(items.length);
	let next = 0;
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (next < items.length) {
			const index = next++;
			out[index] = await run(items[index]);
		}
	}));
	return out;
}

/** roots 아래의 연결 가능한 파일. 심볼릭 링크·정션은 따라가지 않아 루트 밖으로 나가지 않는다 */
export async function listBackendFiles(roots: readonly string[]): Promise<string[]> {
	const found = new Map<string, string>();
	let level = roots.map(root => ({ dir: path.resolve(root), root: path.resolve(root) }));
	while (level.length && found.size < MAX_FILES) {
		const next: typeof level = [];
		await mapLimit(level, CONCURRENCY, async ({ dir, root }) => {
			const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
			const generated = entries.some(entry => entry.isFile() && GENERATED.test(entry.name));
			if (generated && dir !== root) {
				return;
			}
			const inSource = SOURCE_ROOT.test(path.relative(root, dir));
			for (const entry of entries) {
				const file = path.join(dir, entry.name);
				const name = entry.name.toLowerCase();
				if (entry.isDirectory()) {
					if (!name.startsWith('.') && !SKIP_DIRS.has(name) && (inSource || !OUTPUT_DIRS.has(name))) {
						next.push({ dir: file, root });
					}
				} else if (!generated && entry.isFile() && LINK_EXTS.includes(path.extname(name))) {
					found.set(pathKey(file), file);
				}
			}
		});
		level = next;
	}
	return [...found.values()].slice(0, MAX_FILES).sort();
}

/** 실제 경로(링크를 푼 경로)가 roots 중 하나의 안쪽인지 */
export async function isInsideRoots(file: string, roots: readonly string[]): Promise<boolean> {
	const target = await realpath(file).catch(() => undefined);
	if (!target) {
		return false;
	}
	for (const root of roots) {
		const real = await realpath(root).catch(() => undefined);
		if (real && isWithinDir(real, target)) {
			return true;
		}
	}
	return false;
}

/** 파일마다 한 번 읽은 값을 두고, 새로 생기거나 바뀌었다고 알려진 파일만 다시 읽는 색인 */
export class FileIndex<T> {
	private values = new Map<string, { file: string; value?: T }>();
	private list?: readonly string[];
	private readonly stale = new Set<string>();
	private updating: Promise<unknown> = Promise.resolve();

	constructor(private readonly read: (file: string) => Promise<T>) {}

	/** 파일이나 폴더가 바뀌었다 */
	invalidate(file: string): void {
		if (this.list) {
			this.stale.add(pathKey(file));
		}
	}

	/** list는 파일이 생기거나 없어졌을 때만 새 배열이어야 한다 */
	async find(list: readonly string[], match: (value: T) => boolean): Promise<string[]> {
		const job = this.updating.then(() => this.update(list));
		this.updating = job.catch(() => undefined);
		await job;
		return [...this.values.values()].flatMap(({ file, value }) => value !== undefined && match(value) ? file : []);
	}

	private async update(list: readonly string[]): Promise<void> {
		const reread = new Set<string>();
		if (this.list !== list) {
			const next: typeof this.values = new Map();
			for (const file of list) {
				const key = pathKey(file);
				next.set(key, this.values.get(key) ?? { file });
				if (!this.values.has(key)) {
					reread.add(key);
				}
			}
			this.values = next;
			this.list = list;
		}
		const changed = [...this.stale];
		this.stale.clear();
		changed.filter(key => this.values.has(key)).forEach(key => reread.add(key));
		// 폴더째 바뀌면 폴더 알림만 올 수 있다
		const folders = new Set(changed.filter(key => !this.values.has(key)));
		if (folders.size) {
			for (const key of this.values.keys()) {
				for (let dir = path.dirname(key); dir !== path.dirname(dir); dir = path.dirname(dir)) {
					if (folders.has(dir)) {
						reread.add(key);
						break;
					}
				}
			}
		}
		await mapLimit([...reread], CONCURRENCY, async key => {
			const entry = this.values.get(key)!;
			entry.value = await this.read(entry.file).catch(() => {
				// 잠깐 잠긴 파일일 수 있어 다음에 다시 읽는다
				this.stale.add(key);
				return undefined;
			});
		});
	}
}

/** Windows는 드라이브 글자·폴더 이름의 대소문자가 달라도 같은 파일이다 */
export const pathKey = (file: string) => process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file);
