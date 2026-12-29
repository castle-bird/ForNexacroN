/** Codicon names of the items shown in the Palette and the trees. */
const componentIcons: Record<string, string> = {
	Form: 'home', Tabpage: 'browser', Dataset: 'database', Column: 'symbol-field', ConstColumn: 'symbol-constant',
	Button: 'inspect', Edit: 'edit', MaskEdit: 'symbol-numeric', TextArea: 'note', CheckBox: 'pass', CheckBoxSet: 'checklist',
	Radio: 'circle-large', Combo: 'list-selection', MultiCombo: 'tasklist', Calendar: 'calendar', Spin: 'unfold',
	Div: 'folder', PopupDiv: 'multiple-windows', Tab: 'layout-panel', GroupBox: 'group-by-ref-type',
	Grid: 'table', ListBox: 'list-unordered',
	Static: 'symbol-string', ImageViewer: 'file-media', ProgressBar: 'loading', Menu: 'menu',
	TextField: 'symbol-text', MultiLineTextField: 'word-wrap', DateField: 'calendar', SpinField: 'unfold', SelectField: 'list-flat',
	FileUpload: 'cloud-upload', FileDownload: 'cloud-download', WebBrowser: 'globe',
};

export const componentIcon = (type: string) => componentIcons[type] ?? 'symbol-misc';

/** Palette groups in the order they are shown. A type in no group is listed under Others. */
export const paletteGroups: Record<string, string[]> = {
	Input: ['Button', 'Edit', 'MaskEdit', 'TextArea', 'CheckBox', 'CheckBoxSet', 'Radio', 'Combo', 'MultiCombo', 'Calendar', 'Spin'],
	Container: ['Div', 'PopupDiv', 'Tab', 'GroupBox'],
	'Grid/List': ['Grid', 'ListBox'],
	Display: ['Static', 'ImageViewer', 'ProgressBar', 'Menu'],
	Field: ['TextField', 'MultiLineTextField', 'DateField', 'SpinField', 'SelectField'],
	'File/Web': ['FileUpload', 'FileDownload', 'WebBrowser'],
};
