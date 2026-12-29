import assert from 'node:assert/strict';
import { formatCode, registerFormatDocuments } from '../../vscode/format';

suite('Script formatting', () => {
	test('runs the TypeScript formatter on a virtual document', async function () {
		this.timeout(20000);
		const provider = registerFormatDocuments();
		try {
			const result = await formatCode('include "lib::common.xjs";\nthis.run=function(obj:nexacro.Button){return 1;};');
			assert.ok(result.startsWith('include "lib::common.xjs";'));
			assert.match(result, /this.run = function\s*\(obj:\s*nexacro.Button\)/);
		} finally {
			provider.dispose();
		}
	});
});
