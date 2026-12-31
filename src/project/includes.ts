import { readFile } from 'node:fs/promises';
import { scriptFunctions } from '../core/calls';
import type { IncludedScriptInfo } from '../core/protocol';
import { extractScriptBlock, stripBom } from '../core/xfdl';
import { preprocessXscript } from '../core/xscript';
import { resolveServiceUriSafe, type NexacroProject } from './xprj';

/** Script가 include한 파일과 그 파일이 다시 include한 파일. 찾지 못한 파일은 resolvedPath가 없다 */
export async function readIncludes(project: NexacroProject | undefined, script: string): Promise<IncludedScriptInfo[]> {
	const files = new Map<string, IncludedScriptInfo>();
	const read = async (source: string) => {
		for (const { specifier } of preprocessXscript(source).includes) {
			if (files.has(specifier)) { continue; }
			const info: IncludedScriptInfo = { specifier, symbols: [] };
			files.set(specifier, info);
			const resolved = project && await resolveServiceUriSafe(project, specifier);
			const text = resolved && await readFile(resolved, 'utf8').catch(() => undefined);
			if (!resolved || text === undefined) { continue; }
			const code = extractScriptBlock(text)?.text ?? stripBom(text);
			info.resolvedPath = resolved;
			info.symbols = scriptFunctions(code);
			await read(code);
		}
	};
	await read(script);
	return [...files.values()];
}
