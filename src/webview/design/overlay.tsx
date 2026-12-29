import type { Component } from './components';
import { distanceLines } from './distance';
import { boundsOf, type FormModel } from './formModel';

export function Distances({ form, from, to, zoom }: { form: FormModel; from: Component[]; to: string; zoom: number }) {
	const boxes = from.map(item => boundsOf(form.items, item.key)!);
	const target = to ? boundsOf(form.items, to) : { left: 0, top: 0, right: form.width, bottom: form.height };
	if (!from.length || !target || from.some(item => item.key === to)) {
		return null;
	}
	const group = {
		left: Math.min(...boxes.map(box => box.left)), top: Math.min(...boxes.map(box => box.top)),
		right: Math.max(...boxes.map(box => box.right)), bottom: Math.max(...boxes.map(box => box.bottom)),
	};
	const size = 100 / zoom;
	return (
		<svg className="distances" width={form.width} height={form.height}>
			{distanceLines(group, target).map(({ x1, y1, x2, y2, horizontal, guide }, index) => {
				const length = Math.abs(horizontal ? x2 - x1 : y2 - y1);
				return length > 0 && (
					<g key={index} strokeWidth={size} fontSize={11 * size}>
						<line x1={x1} y1={y1} x2={x2} y2={y2} />
						{guide && <line {...guide} strokeDasharray={3 * size} />}
						<text x={(x1 + x2) / 2 + (horizontal ? 0 : 4 * size)} y={(y1 + y2) / 2 - (horizontal ? 4 * size : 0)}
							textAnchor={horizontal ? 'middle' : 'start'} strokeWidth={3 * size}>{formatPixel(length)}</text>
					</g>
				);
			})}
		</svg>
	);
}

export function formatPixel(value: number): number {
	return Number(value.toFixed(2));
}
