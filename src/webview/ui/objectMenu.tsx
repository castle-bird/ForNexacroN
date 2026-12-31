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
	const { openSource, openDataset, addColumn, copyDataset, paste, removeDataset } = useDesign();
	const { dataset, element } = node;
	const column = dataset === element ? undefined : element;
	return (
		<Menu key={x + ',' + y} x={x} y={y} onClose={onClose}>
			{dataset && <MenuItem label="편집…" shortcut="Enter" action={() => openDataset(dataset.id)} />}
			{dataset && <MenuItem label="이름 바꾸기" shortcut="F2" action={rename} />}
			{dataset && !column && <MenuItem label="컬럼 추가" action={() => addColumn(dataset) && unfold()} />}
			<MenuItem label="소스 보기" shortcut="F12" action={() => openSource(element)} />
			{dataset && <MenuSeparator />}
			{dataset && !column && <MenuItem label="복사" shortcut="Ctrl+C" action={() => copyDataset(dataset)} />}
			{dataset && !column && <MenuItem label="붙여넣기" shortcut="Ctrl+V" action={() => paste(true)} />}
			{dataset && <MenuItem label="삭제" action={() => removeDataset(dataset, column)} />}
		</Menu>
	);
}
