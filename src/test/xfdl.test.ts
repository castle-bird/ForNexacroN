import assert from 'node:assert/strict';
import path from 'node:path';
import { isXfdl } from '../core/xfdl';
import { findProjectRoot, runDeployCommand } from '../project/xprj';

suite('Phase 0 core & project', () => {
	test('isXfdl recognizes FDL root with optional BOM and XML prolog', () => {
		assert.equal(isXfdl('\uFEFF<?xml version="1.0" encoding="utf-8"?>\r\n<FDL version="2.1"></FDL>'), true);
		assert.equal(isXfdl('<!-- note --><FDL><Form id="A"/></FDL>'), true);
		assert.equal(isXfdl('<?xml version="1.0"?><Project version="2.1"/>'), false);
		assert.equal(isXfdl(''), false);
	});

	test('findProjectRoot locates nearest .xprj upward from fixture form', async () => {
		const fixtureForm = path.resolve('src/test/fixtures/Form_Sample.xfdl');
		const found = await findProjectRoot(fixtureForm);
		assert.ok(found);
		assert.equal(path.basename(found.xprjPath), 'sample.xprj');
	});

	test('runDeployCommand runs SDK-free fake deploy stub for success and failure', async () => {
		const stub = path.resolve('src/test/fixtures/fakeDeploy.mjs');
		const ok = await runDeployCommand(process.execPath, [stub]);
		assert.equal(ok.exitCode, 0);
		assert.match(ok.stdout, /Success 1, Fail 0/);

		const fail = await runDeployCommand(process.execPath, [stub, '--fail']);
		assert.equal(fail.exitCode, 1);
		assert.match(fail.stderr, /Syntax error/);
	});
});
