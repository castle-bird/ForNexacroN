import { useRef, useState, type RefObject } from 'react';
import { Group, Panel, Separator, usePanelRef, type PanelImperativeHandle } from 'react-resizable-panels';
import { useEditorStore } from '../store';
import { InspectorPane } from '../ui/inspectorPane';
import { TreePane } from '../ui/treePane';

type Split = 'both' | 'top' | 'bottom';

/** One half can fill the panel. The other keeps its tab bar and opens again at the size it had. */
function useSplit() {
	const top = usePanelRef();
	const bottom = usePanelRef();
	const [split, setSplit] = useState<Split>('both');
	const share = useRef(50);

	function onResize() {
		if (!top.current || !bottom.current) {
			return;
		}
		const next = bottom.current.isCollapsed() ? 'top' : top.current.isCollapsed() ? 'bottom' : 'both';
		setSplit(next);
		const percent = top.current.getSize().asPercentage;
		if (next === 'both' && percent > 10 && percent < 90) {
			share.current = percent;
		}
	}

	function toggle(half: 'top' | 'bottom') {
		const [grow, shrink] = half === 'top' ? [top, bottom] : [bottom, top];
		if (split === half) {
			shrink.current?.expand();
			top.current?.resize(share.current + '%');
			return;
		}
		grow.current?.expand();
		shrink.current?.collapse();
	}

	return { top, bottom, split, onResize, toggle };
}

export function RightPanel({ panel, open, onOpen }: {
	panel: RefObject<PanelImperativeHandle | null>;
	open: boolean;
	onOpen: (open: boolean) => void;
}) {
	const font = useEditorStore(state => state.view.panelFont);
	const { top, bottom, split, onResize, toggle } = useSplit();
	return (
		<Panel id="right-panel" className="right-panel" panelRef={panel} defaultSize={320} minSize={240} collapsible collapsedSize={0}
			onResize={size => onOpen(size.asPercentage > 0)}>
			<div className="right-panel-content" data-panel-font={font} inert={!open}>
				<Group orientation="vertical">
					<Panel className="right-panel-top" panelRef={top} defaultSize="50%" minSize={120} collapsible collapsedSize={34} onResize={onResize}>
						<InspectorPane collapsed={split === 'bottom'} maximize={{ on: split === 'top', toggle: () => toggle('top') }} />
					</Panel>
					<Separator className="resizer right-panel-split" />
					<Panel className="right-panel-bottom" panelRef={bottom} defaultSize="50%" minSize={120} collapsible collapsedSize={34} onResize={onResize}>
						<TreePane collapsed={split === 'top'} maximize={{ on: split === 'bottom', toggle: () => toggle('bottom') }} />
					</Panel>
				</Group>
			</div>
		</Panel>
	);
}
