import assert from 'node:assert/strict';
import { alignRects, planRects, snapBox } from '../core/arrange';
import { layoutRects, type Rect } from '../core/layout';

const box = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

suite('Arranging components', () => {
	test('lines up with the first component and spreads the inner ones', () => {
		const rects = [box(10, 10, 100, 30), box(200, 50, 40, 20), box(120, 90, 20, 20)];
		assert.deepEqual(alignRects(rects, 'right').map(rect => rect.x), [10, 70, 90]);
		assert.deepEqual(alignRects(rects, 'middle').map(rect => rect.y), [10, 15, 15]);
		assert.deepEqual(alignRects(rects, 'width').map(rect => rect.width), [100, 100, 100]);
		assert.deepEqual(alignRects(rects, 'columns').map(rect => rect.x), [10, 200, 145]);
	});

	test('moves components that refer to each other to their own targets', () => {
		const items: Record<string, string>[] = [
			{ id: 'b', left: 'a:10', top: '5', width: '50', height: '20' },
			{ id: 'a', left: '10%', top: '5', width: '100', height: '20' },
			{ id: 'c', left: 'b:10', right: '40', top: 'a:5', height: '20' },
		];
		const parent = { width: 500, height: 200 };
		const before = layoutRects(items, 500, 200, new Set());
		const shifted = new Map(items.slice(0, 2).map((item, index) => [item.id, { ...before[index], x: before[index].x + 5 }]));
		// Moving both keeps the reference.
		assert.deepEqual([...planRects(items, parent, shifted)!], [['a', { left: '11%' }]]);

		const targets = new Map([['a', box(0, 40, 100, 20)], ['b', box(300, 40, 50, 20)]]);
		const plan = planRects(items, parent, targets)!;
		const after = layoutRects(items.map(item => ({ ...item, ...plan.get(item.id) })), 500, 200, new Set());
		assert.deepEqual(after.slice(0, 2).map(rect => [Math.round(rect.x), rect.y]), [[300, 40], [0, 40]]);
		assert.equal(plan.has('c'), false);
	});

	test('refuses a size that the component cannot have', () => {
		const items: Record<string, string>[] = [
			{ id: 'a', left: '0', top: '0', width: '50', height: '20' },
			{ id: 'b', right: '10', top: '0', width: '100', height: '20', minwidth: '80' },
		];
		assert.equal(planRects(items, { width: 500, height: 200 }, new Map([['b', box(440, 0, 50, 20)]])), undefined);
	});

	test('snaps edges and centers within reach, and only the edge being resized', () => {
		const other = { left: 100, top: 0, right: 200, bottom: 40 };
		const moved = snapBox({ left: 103, top: 100, right: 153, bottom: 120 }, [other], '', 5);
		assert.deepEqual([moved.dx, moved.dy], [-3, 0]);
		assert.deepEqual(moved.guides, [{ x1: 100, x2: 100, y1: 0, y2: 120 }]);
		const resized = snapBox({ left: 103, top: 100, right: 197, bottom: 120 }, [other], 'e', 5);
		assert.equal(resized.dx, 3);
		assert.deepEqual(snapBox({ left: 110, top: 100, right: 160, bottom: 120 }, [other], '', 5).guides, []);
	});
});
