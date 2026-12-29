import { useDesign } from '../design/designContext';
import type { ObjectNode } from '../design/objectTree';
import { Menu, MenuItem, MenuSeparator } from './menu';

/** Context menu of a form Dataset, a column or another object of the Form. */
export function ObjectMenu({ x, y, node, rename, unfold, onClose }: {
	x: number;
	y: number;
	node: ObjectNode;
	rename: () => void;
	unfold: () => void;
	onClose: () => void;
}) {
	const { openSource, setEditing, addColumn, removeDataset } = useDesign();
	const { dataset, element } = node;
	const column = dataset?.element === element ? undefined : element;
	return (
		<Menu key={x + ',' + y} x={x} y={y} onClose={onClose}>
			{dataset && <MenuItem label="편집…" shortcut="Enter" action={() => setEditing(dataset.index)} />}
			{dataset && <MenuItem label="이름 바꾸기" shortcut="F2" action={rename} />}
			{dataset && !column && <MenuItem label="컬럼 추가" action={() => addColumn(dataset.element) && unfold()} />}
			<MenuItem label="소스 보기" shortcut="F12" action={() => openSource(element)} />
			{dataset && <MenuSeparator />}
			{dataset && <MenuItem label="삭제" action={() => removeDataset(dataset.element, column)} />}
		</Menu>
	);
}
