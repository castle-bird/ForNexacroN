import assert from 'node:assert/strict';
import { defaultViewSettings, readViewSettings } from '../core/viewSettings';

suite('View settings', () => {
	test('merges panel orders independently', () => {
		const stored = readViewSettings({ inspectorTabOrder: ['Bind', 'Property'] });
		assert.deepEqual(readViewSettings({ treeTabOrder: ['Objects', 'Outline'], inspectorTabOrder: [1] }, stored),
			{ ...stored, treeTabOrder: ['Objects', 'Outline'] });
	});

	test('drops stored values that do not fit', () => {
		assert.deepEqual(readViewSettings(undefined), defaultViewSettings);
		assert.deepEqual(readViewSettings({ tabOrder: {}, tabPosition: 'left', jsApiWidth: '3', animation: 1, unknown: 1 }), defaultViewSettings);
		const stored = readViewSettings({ tabOrder: ['a'], tabPosition: 'bottom', minimap: false });
		assert.deepEqual(stored, { ...defaultViewSettings, tabOrder: ['a'], tabPosition: 'bottom', minimap: false });
		assert.deepEqual(readViewSettings({ minimap: true, tabOrder: [1] }, stored), { ...stored, minimap: true });
	});
});
