import { createContext, use, type ReactNode } from 'react';
import { elementRange } from '../../core/designEdit';
import { showSource } from '../navigation';
import { clipboardCommands, usePastedClip } from './clipboardCommands';
import { componentCommands } from './componentCommands';
import { indices } from './components';
import { datasetCommands } from './datasetCommands';
import { eventCommands } from './eventCommands';
import { gridCommands } from './gridCommands';
import { layoutCommands } from './layoutCommands';
import { positionCommands } from './positionCommands';
import { useDesignModel, type DesignModel } from './useDesignModel';
import { useDesignShortcuts } from './useDesignShortcuts';

function createDesign(model: DesignModel) {
	const grid = gridCommands(model);
	const components = componentCommands(model);
	/** Shows the tag of an element, or of the Form, in Source. */
	function openSource(element = model.form?.element) {
		if (element) {
			const range = elementRange(model.xml, indices(element), element.tagName);
			showSource(model.xml, range?.start ?? 0, range?.end);
		}
	}
	return {
		...model,
		...components,
		...clipboardCommands(model, components.remove),
		...datasetCommands(model),
		...eventCommands(model),
		...grid,
		...positionCommands(model),
		...layoutCommands(model),
		openSource,
		/** Shows the tag of the selected Grid cell or component. */
		openSelectedSource: () => openSource(grid.sourceElement()),
	};
}

export type Design = ReturnType<typeof createDesign>;

const DesignContext = createContext<Design | undefined>(undefined);

export function DesignProvider({ children }: { children: ReactNode }) {
	const design = createDesign(useDesignModel());
	useDesignShortcuts(design);
	usePastedClip(design);
	return <DesignContext value={design}>{children}</DesignContext>;
}

export function useDesign() {
	const design = use(DesignContext);
	if (!design) {
		throw new Error('DesignProvider is missing.');
	}
	return design;
}
