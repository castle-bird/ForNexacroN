import { copyFile, lstat, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';

type Skip = (name: string) => boolean;

/** Waits for every task before it fails, so that no file is still being written afterwards. */
async function all(tasks: Array<Promise<void>>): Promise<void> {
	for (const result of await Promise.allSettled(tasks)) {
		if (result.status === 'rejected') {
			throw result.reason;
		}
	}
}

async function walk(
	root: string, skip: Skip, onFile: (relative: string, stamp: string) => Promise<void> | void, onDir?: (relative: string) => Promise<unknown>, accept?: Skip, dir = '',
): Promise<void> {
	await onDir?.(dir);
	await all((await readdir(path.join(root, dir), { withFileTypes: true })).filter(({ name }) => !skip(name)).map(async entry => {
		const relative = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			await walk(root, skip, onFile, onDir, accept, relative);
		} else if (entry.isFile() && (!accept || accept(entry.name))) {
			const info = await lstat(path.join(root, relative), { bigint: true });
			// The change time also moves when a tool restores the old modification time.
			await onFile(relative, [info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':'));
		}
	}));
}

/** Identifies every file under `root` (or only the names that `accept` takes) without reading it. Links are left out. */
export async function scanTree(root: string, skip: Skip = () => false, accept?: Skip): Promise<Map<string, string>> {
	const files = new Map<string, string>();
	await walk(root, skip, (relative, stamp) => void files.set(relative, stamp), undefined, accept);
	return files;
}

/** Copies files and empty folders without following links. */
export function copyTree(from: string, to: string, skip: Skip = () => false): Promise<void> {
	return walk(from, skip,
		relative => copyFile(path.join(from, relative), path.join(to, relative)),
		dir => mkdir(path.join(to, dir), { recursive: true }));
}
