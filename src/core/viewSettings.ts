/** Editor appearance shared by every screen. The host keeps it in globalState. */
export interface ViewSettings {
	tabPosition: 'top' | 'bottom';
	/** Tab ids in the order the user dragged them to. */
	tabOrder: string[];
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
	panelFont: 'editor',
	animation: true,
	minimap: true,
	codeBlame: true,
	jsApiPanel: true,
	jsApiWidth: 300,
	jsApiFavorites: [],
	paletteFavorites: [],
};
