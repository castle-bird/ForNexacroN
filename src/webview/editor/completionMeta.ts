import type { Completion } from '@codemirror/autocomplete';
import type { MetaObject, SdkMetaIndex } from '../../core/metainfoTypes';

export const isRegisteredObject = ({ registration }: MetaObject) => registration === 'allow' || registration === 'system';

export function classOption(obj: MetaObject): Completion {
	return { label: obj.shortName, type: 'class', detail: obj.id, info: obj.description || undefined };
}

export function resolveMetaObject(meta: SdkMetaIndex, nameOrId: string): MetaObject | undefined {
	const direct = meta.objects[nameOrId];
	if (direct) {
		return direct;
	}
	const mapped = meta.byShortName[nameOrId];
	if (mapped) {
		return meta.objects[mapped];
	}
	const short = nameOrId.replace(/^nexacro\./, '');
	const byShort = meta.byShortName[short];
	return byShort ? meta.objects[byShort] : undefined;
}
