export interface MetaProperty {
	name: string;
	group: string;
	edittype: string;
	defaultvalue: string;
	enuminfo?: string;
	enuminfo2?: string;
	composit?: boolean;
	delimiter?: string;
	unitinfo?: string;
	readonly?: boolean;
	hidden?: boolean;
	deprecated?: boolean;
	unused?: boolean;
	bind?: boolean;
	expr?: boolean;
	description: string;
}

export interface MetaArgument {
	name: string;
	type: string;
	description: string;
}

export interface MetaMethod {
	unused?: boolean;
	deprecated?: boolean;
	name: string;
	syntax: string;
	returnType: string;
	description: string;
	args: MetaArgument[];
}

export interface MetaEvent {
	unused?: boolean;
	deprecated?: boolean;
	name: string;
	syntax: string;
	eventInfoType: string;
	description: string;
}

export function available(member: MetaMethod | MetaEvent) {
	return !member.unused && !member.deprecated;
}

export function enumChoices(property: MetaProperty, enums: SdkMetaIndex['enums'], value: string) {
	const { enuminfo, enuminfo2, composit } = property;
	const delimiter = property.delimiter || (enuminfo2 ? ' ' : '');
	const split = delimiter && (composit || enuminfo2) ? value.lastIndexOf(delimiter) : -1;
	const prefix = split < 0 ? '' : value.slice(0, split + delimiter.length);
	const key = prefix && enuminfo2 ? enuminfo2 : enuminfo;
	const used = composit ? prefix.split(delimiter).map(part => part.trim()) : [];
	return { prefix, choices: key ? enums[key]?.filter(item => !used.includes(item.name)) : undefined };
}

export interface MetaObject {
	id: string;
	shortName: string;
	inheritance: string;
	registration: string;
	container: boolean;
	defaultWidth: string;
	defaultHeight: string;
	dblclickEvent: string;
	description: string;
	properties: MetaProperty[];
	methods: MetaMethod[];
	events: MetaEvent[];
	statuses: string[];
	controls: Array<{ name: string; classname: string }>;
}

export interface MetaEnumValue {
	name: string;
	description: string;
}

export interface SdkMetaIndex {
	sdkVersion: string;
	language: string;
	objects: Record<string, MetaObject>;
	byShortName: Record<string, string>;
	enums: Record<string, MetaEnumValue[]>;
	units: Record<string, string[]>;
}
