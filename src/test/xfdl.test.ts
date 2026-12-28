import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { extractScriptBlock, isXfdl, planMinimalReplace, planScriptEdit } from '../core/xfdl';
import { inspectXmlEncoding } from '../project/encoding';
import { parseMetaInfoXml } from '../project/metainfo';
import {
	findProjectRoot,
	loadNexacroProject,
	resolveServiceUri,
	reverseServiceUri,
	runDeployCommand,
} from '../project/xprj';

suite('Phase 1a core & project', () => {
	test('isXfdl recognizes FDL root with optional BOM and XML prolog', () => {
		assert.equal(isXfdl('\uFEFF<?xml version="1.0" encoding="utf-8"?>\r\n<FDL version="2.1"></FDL>'), true);
		assert.equal(isXfdl('<!-- note --><FDL><Form id="A"/></FDL>'), true);
		assert.equal(isXfdl('<?xml version="1.0"?><Project version="2.1"/>'), false);
		assert.equal(isXfdl(''), false);
	});

	test('extractScriptBlock & planScriptEdit preserve offsets and reject CDATA end token', async () => {
		const xjsRaw = await readFile(path.resolve('src/test/fixtures/common.xjs'), 'utf8');
		const block = extractScriptBlock(xjsRaw);
		assert.ok(block);
		assert.equal(block.isCdata, true);
		assert.match(block.text, /gfnAlert/);
		assert.equal(xjsRaw.slice(block.contentStart, block.contentEnd), block.text);

		const bad = planScriptEdit(xjsRaw, 'var s = "]]>";');
		assert.ok(bad.error);

		const formRaw = await readFile(path.resolve('src/test/fixtures/Form_Sample.xfdl'), 'utf8');
		const insert = planScriptEdit(formRaw, 'this.fnInit = function() {};');
		assert.ok(insert.edit);
		const updated = formRaw.slice(0, insert.edit.start) + insert.edit.text + formRaw.slice(insert.edit.end);
		assert.ok(extractScriptBlock(updated)?.text.includes('fnInit'));

		const minimal = planMinimalReplace('abc123xyz', 'abc999xyz');
		assert.deepEqual(minimal, { start: 3, end: 6, text: '999' });
	});

	test('loadNexacroProject parses .xprj, services, global datasets and blocks path traversal', async () => {
		const fixtureForm = path.resolve('src/test/fixtures/Form_Sample.xfdl');
		const found = await findProjectRoot(fixtureForm);
		assert.ok(found);
		assert.equal(path.basename(found.xprjPath), 'sample.xprj');

		const project = await loadNexacroProject(found.xprjPath);
		assert.deepEqual(project.screenIds, ['Desktop_screen']);
		assert.deepEqual(project.appVariables.datasets, ['gds_user']);
		assert.equal(reverseServiceUri(project, fixtureForm), 'Base::Form_Sample.xfdl');
		assert.equal(
			resolveServiceUri(project, 'lib::common.xjs'),
			path.resolve('src/test/fixtures/common.xjs'),
		);
		assert.equal(resolveServiceUri(project, 'lib::../../package.json'), undefined);
	});

	test('inspectXmlEncoding distinguishes UTF-8, UTF-8 BOM, and unsupported EUC-KR', () => {
		const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<?xml version="1.0" encoding="utf-8"?><FDL/>')]);
		assert.equal(inspectXmlEncoding(bom).encoding, 'utf8bom');
		assert.equal(inspectXmlEncoding(bom).unsupportedByDeploy, false);

		const euc = Buffer.from('<?xml version="1.0" encoding="euc-kr"?><FDL/>', 'latin1');
		assert.equal(inspectXmlEncoding(euc).encoding, 'euckr');
		assert.equal(inspectXmlEncoding(euc).unsupportedByDeploy, true);
	});

	test('parseMetaInfoXml orders method arguments by Syntax text instead of XML child order', () => {
		const xml = `<?xml version="1.0" encoding="utf-8"?>
<MetaInfo version="2.0">
  <Object id="nexacro.Button">
    <ObjectInfo classname="nexacro.Button" shorttypename="Button" registration="allow"/>
    <MethodInfo>
      <Method name="addEventHandler" description="이벤트 추가">
        <Syntax text="Button.addEventHandler(strEventID, objFunc, objTarget);">
          <Return type="Number" description="index"/>
          <Arguments>
            <Argument name="objTarget" type="Object" description="target"/>
            <Argument name="strEventID" type="String" description="event id"/>
            <Argument name="objFunc" type="Function" description="handler"/>
          </Arguments>
        </Syntax>
      </Method>
    </MethodInfo>
  </Object>
</MetaInfo>`;
		const parsed = parseMetaInfoXml(xml);
		assert.equal(parsed.objects.length, 1);
		assert.deepEqual(
			parsed.objects[0].methods[0].args.map(a => a.name),
			['strEventID', 'objFunc', 'objTarget'],
		);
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
