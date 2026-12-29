import { createContext, use, type ReactNode } from 'react';
import { elementRange } from '../../core/designEdit';
import { showSource } from '../navigation';
import { componentCommands } from './componentCommands';
import { indices } from './components';
import { datasetCommands } from './datasetCommands';
import { eventCommands } from './eventCommands';
import { gridCommands } from './gridCommands';
import { positionCommands } from './positionCommands';
import { useDesignModel, type DesignModel } from './useDesignModel';
import { useDesignShortcuts } from './useDesignShortcuts';

function createDesign(model: DesignModel) {
	return {
		...model,
		...componentCommands(model),
		...datasetCommands(model),
		...eventCommands(model),
		...gridCommands(model),
		...positionCommands(model),
		/** Shows the tag of an element, or of the Form, in Source. */
		openSource(element = model.form?.element) {
			if (element) {
				showSource(model.xml, elementRange(model.xml, indices(element), element.tagName)?.start ?? 0);
			}
		},
	};
}

export type Design = ReturnType<typeof createDesign>;

const DesignContext = createContext<Design | undefined>(undefined);

export function DesignProvider({ children }: { children: ReactNode }) {
	const design = createDesign(useDesignModel());
	useDesignShortcuts(design);
	return <DesignContext value={design}>{children}</DesignContext>;
}

export function useDesign() {
	const design = use(DesignContext);
	if (!design) {
		throw new Error('DesignProvider is missing.');
	}
	return design;
}
