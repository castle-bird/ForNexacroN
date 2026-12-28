export interface MetaProperty {
	name: string;
	group: string;
	edittype: string;
	defaultvalue: string;
	enuminfo?: string;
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
	name: string;
	syntax: string;
	returnType: string;
	description: string;
	args: MetaArgument[];
}

export interface MetaEvent {
	name: string;
	syntax: string;
	eventInfoType: string;
	description: string;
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
