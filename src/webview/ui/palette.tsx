import { defaults } from '../design/components';
import { useDesign } from '../design/designContext';
import { useEditorStore } from '../store';

export function PalettePane() {
	const { tool, setTool } = useDesign();
	const registered = useEditorStore(state => state.project?.components);
	return (
		<aside className="palette-pane" aria-label="Palette">
			<header><span>Palette</span></header>
			<div className="palette-list">
				{[...defaults.keys()].filter(type => !registered?.length || registered.includes(type)).map(type => (
					<button key={type} type="button" className="palette-component" data-type={type} aria-pressed={tool === type}
						onClick={() => setTool(tool === type ? undefined : type)}>{type}</button>
				))}
			</div>
		</aside>
	);
}
