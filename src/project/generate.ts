import { copyFile, cp, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

/** 폴더 전체를 덮는 자리(`/`, `C:\`)와 프로젝트 원본 폴더를 막고 Generate 출력 폴더의 절대 경로를 구한다. */
export function resolveGenerateDir(
	value: string,
	base: { projectDir: string; workspaceDir?: string },
): { dir: string } | { problem: string } {
	const input = value.trim();
	if (!input) {
		return { problem: 'Generate 출력 경로를 지정해 주세요.' };
	}
	// `C:nexacro` means the current folder of that drive, which nobody can see.
	if (/^[a-z]:(?![\\/])/i.test(input)) {
		return { problem: '드라이브 이름 뒤에 폴더까지 입력해 주세요.' };
	}
	const dir = path.resolve(base.workspaceDir ?? base.projectDir, input);
	if (dir === path.parse(dir).root) {
		return { problem: '드라이브 최상위 폴더는 출력 경로로 쓸 수 없습니다.' };
	}
	if (path.relative(base.projectDir, dir) === '') {
		return { problem: '프로젝트 원본 폴더는 출력 경로로 쓸 수 없습니다. 다른 폴더를 지정해 주세요.' };
	}
	return { dir };
}

/** 원본 파일(프로젝트 기준 상대 경로)에서 만들어진 결과 파일을 출력 폴더 기준 상대 경로로 찾는다. */
export async function generatedFiles(output: string, sources: readonly string[]): Promise<string[]> {
	const found = new Set<string>();
	const styles = sources.filter(source => /\.xcss$/i.test(source));
	for (const source of sources) {
		if (!styles.includes(source) && (await stat(path.join(output, source + '.js')).catch(() => undefined))?.isFile()) {
			found.add(path.normalize(source + '.js'));
		}
	}
	if (styles.length) {
		const sheets = (await listFiles(output)).filter(file => /\.(?:css|map\.js)$/i.test(file) && !/^nexacrolib[\\/]/i.test(file));
		for (const source of styles) {
			const dir = path.dirname(path.normalize(source));
			const name = path.basename(source, path.extname(source)).toLowerCase();
			for (const sheet of sheets) {
				// theme.xcss compiles next to itself, xcssrc::app.xcss to xcssrc_app_* in the theme folder.
				const file = path.basename(sheet).toLowerCase();
				const at = path.dirname(sheet) === dir ? file.indexOf(name) : file.indexOf('_' + name) + 1 || -1;
				const own = path.dirname(sheet) === dir ? at === 0 : at > 0;
				if (own && /^[_.]/.test(file.slice(at + name.length))) {
					found.add(sheet);
				}
			}
		}
	}
	return [...found];
}

/**
 * 빌드 결과를 출력 폴더에 더한다. 같은 이름의 파일만 덮어쓰고, 원래 있던 다른 파일은 지우지 않는다.
 * `files`를 주면 그 파일만 복사한다. 복사한 파일 수를 돌려준다.
 */
export async function copyGeneratedOutput(output: string, target: string, files?: readonly string[]): Promise<number> {
	await mkdir(target, { recursive: true });
	if (!files) {
		await cp(output, target, { recursive: true, force: true });
		return (await listFiles(output)).length;
	}
	for (const file of files) {
		const destination = path.join(target, file);
		await mkdir(path.dirname(destination), { recursive: true });
		await copyFile(path.join(output, file), destination);
	}
	return files.length;
}

/** 아직 Generate한 적 없는 폴더에서 전체 Generate가 덮어쓸 최상위 파일(`index.html` 등) */
export async function overwrittenFiles(output: string, target: string): Promise<string[]> {
	if (await stat(path.join(target, 'nexacrolib')).catch(() => undefined)) {
		return [];
	}
	const existing = new Set((await readdir(target).catch(() => [])).map(name => name.toLowerCase()));
	return (await readdir(output, { withFileTypes: true }))
		.filter(entry => entry.isFile() && existing.has(entry.name.toLowerCase())).map(entry => entry.name);
}

async function listFiles(dir: string): Promise<string[]> {
	return (await readdir(dir, { recursive: true, withFileTypes: true }))
		.filter(entry => entry.isFile()).map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)));
}
