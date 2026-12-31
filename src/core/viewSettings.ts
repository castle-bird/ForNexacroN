/** Editor appearance shared by every screen. The host keeps it in globalState. */
export interface ViewSettings {
	tabPosition: 'top' | 'bottom';
	/** Tab ids in the order the user dragged them to. */
	tabOrder: string[];
	inspectorTabOrder: string[];
	treeTabOrder: string[];
	panelFont: 'ui' | 'editor';
	animation: boolean;
	minimap: boolean;
	codeBlame: boolean;
	jsApiPanel: boolean;
	jsApiWidth: number;
	jsApiFavorites: string[];
	paletteFavorites: string[];
}

export const defaultViewSettings: ViewSettings = {
	tabPosition: 'top',
	tabOrder: [],
	inspectorTabOrder: [],
	treeTabOrder: [],
	panelFont: 'editor',
	animation: true,
	minimap: true,
	codeBlame: true,
	jsApiPanel: true,
	jsApiWidth: 300,
	jsApiFavorites: [],
	paletteFavorites: [],
};

const choices: { [K in keyof ViewSettings]?: readonly ViewSettings[K][] } = { tabPosition: ['top', 'bottom'], panelFont: ['ui', 'editor'] };

/** Takes the values that fit from stored or received data. An older version may have stored something else. */
export function readViewSettings(data: unknown, base = defaultViewSettings): ViewSettings {
	const given = (data ?? {}) as Record<string, unknown>;
	return Object.fromEntries((Object.keys(base) as (keyof ViewSettings)[]).map(name => {
		const value = given[name];
		const fits = Array.isArray(base[name]) ? Array.isArray(value) && value.every(item => typeof item === 'string')
			: typeof value === typeof base[name] && !Number.isNaN(value) && ((choices[name] as readonly unknown[] | undefined)?.includes(value) ?? true);
		return [name, fits ? value : base[name]];
	})) as unknown as ViewSettings;
}
