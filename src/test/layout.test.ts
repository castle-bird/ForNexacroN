import assert from 'node:assert/strict';
import { layoutRects } from '../core/layout';

suite('Design layout', () => {
	test('resolves forward references, fractional percentages and opposite anchors per axis', () => {
		const warnings = new Set<string>();
		const boxes = layoutRects([
			{ id: 'a', right: 'b:5', width: '40', top: '5', height: '20' },
			{ id: 'b', left: '25.25%', right: '10', top: 'a:3', height: '40' },
		], 600, 300, warnings);
		assert.deepEqual(boxes, [
			{ x: 106.5, y: 5, width: 40, height: 20 },
			{ x: 151.5, y: 28, width: 438.5, height: 40 },
		]);
		assert.equal(warnings.size, 0);
	});

	test('reports cycles and missing references without losing the other axis', () => {
		const warnings = new Set<string>();
		const boxes = layoutRects([
			{ id: 'first', left: 'second:2', top: '3', width: '10', height: '15' },
			{ id: 'second', left: 'first:2', top: 'missing:0', width: '20', height: '10' },
		], 600, 300, warnings);
		assert.equal(warnings.size, 2);
		assert.equal(boxes[0].y, 3);
	});
});
