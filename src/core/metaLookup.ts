import type { MetaObject, SdkMetaIndex } from './metainfoTypes';

export const isRegisteredObject = ({ registration }: MetaObject) => registration === 'allow' || registration === 'system';

/** `Grid`, `nexacro.Grid`처럼 짧은 이름이나 ID로 찾는다 */
export function resolveMetaObject(meta: SdkMetaIndex, nameOrId: string): MetaObject | undefined {
	const short = nameOrId.replace(/^nexacro\./, '');
	return meta.objects[nameOrId] ?? meta.objects[meta.byShortName[nameOrId]] ?? meta.objects[meta.byShortName[short]];
}

export const nexacroApi = (meta: SdkMetaIndex) => meta.objects['nexacro.NexacroAPI'] ?? resolveMetaObject(meta, 'NexacroAPI');
