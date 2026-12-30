import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { extractScriptBlock, isXfdl, planMinimalReplace, planScriptEdit, planSourceEdit, scriptOffsetToXml, xmlOffsetToScript } from '../core/xfdl';
import { pickPreferredSdk } from '../project/discover';
import { inspectXmlEncoding } from '../project/encoding';
import { parseMetaInfoXml } from '../project/metainfo';
import {
	findProjectRoot,
	loadNexacroProject,
	resolveServiceUri,
	resolveServiceUriSafe,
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

	test('extractScriptBlock & planScriptEdit preserve offsets, reject CDATA end, ignore comments, and handle quoted >', async () => {
		const xjsRaw = await readFile(path.resolve('src/test/fixtures/common.xjs'), 'utf8');
		const block = extractScriptBlock(xjsRaw);
		assert.ok(block);
		assert.equal(block.isCdata, true);
		assert.match(block.text, /gfnAlert/);
		assert.equal(xjsRaw.slice(block.contentStart, block.contentEnd), block.text);

		// 스크립트 내 `]]>`는 표준 XML CDATA 분할(`]]]]><![CDATA[>`)로 인코딩·복원되어야 한다
		const escapedPlan = planScriptEdit(xjsRaw, 'var a = "<![CDATA[";\nvar b = "]]></Script>";\nvar c = 1;');
		assert.ok(escapedPlan.edit);
		const afterEscape = xjsRaw.slice(0, escapedPlan.edit.start) + escapedPlan.edit.text + xjsRaw.slice(escapedPlan.edit.end);
		assert.match(afterEscape, /]]]]><!\[CDATA\[><\/Script>/);
		const splitBlock = extractScriptBlock(afterEscape);
		assert.ok(splitBlock);
		assert.equal(splitBlock.readonlyReason, undefined);
		assert.equal(splitBlock.text, 'var a = "<![CDATA[";\nvar b = "]]></Script>";\nvar c = 1;');
		const cIdx = splitBlock.text.indexOf('var c = 1;');
		const cXml = scriptOffsetToXml(afterEscape, splitBlock, cIdx);
		assert.equal(afterEscape.slice(cXml, cXml + 10), 'var c = 1;');
		assert.equal(xmlOffsetToScript(afterEscape, splitBlock, cXml), cIdx);

		// CDATA 사이에 주석이나 공백으로 진짜 분리된 복수 CDATA는 여전히 읽기 전용 보호
		const separatedCdata = '<FDL><Form id="F"><Script type="xscript5.1"><![CDATA[var a = 1;]]><!-- split --><![CDATA[var b = 2;]]></Script></Form></FDL>';
		assert.ok(extractScriptBlock(separatedCdata)?.readonlyReason);

		// 실제 Form 뒤 주석 안의 `</Form>`에 삽입되지 않고 실제 `</Form>` 직전에 삽입되어야 한다
		const withComment = '<FDL><Form id="F"><Layouts/></Form><!-- </Form> --></FDL>';
		const inserted = planScriptEdit(withComment, 'var x = 1;');
		assert.ok(inserted.edit);
		const afterInsert = withComment.slice(0, inserted.edit.start) + inserted.edit.text + withComment.slice(inserted.edit.end);
		assert.match(afterInsert, /<Script type="xscript5\.1"><!\[CDATA\[var x = 1;\]\]><\/Script>\n<\/Form><!-- <\/Form> -->/);

		// 속성 안에 `>`가 포함된 `<Script attr=">"/>`도 기존 태그를 교체한다(중복 Script 생성 방지)
		const quotedScript = '<FDL><Form id="F"><Script type="xscript5.1" note="a>b"/></Form></FDL>';
		const replaced = planScriptEdit(quotedScript, 'var y = 2;');
		assert.ok(replaced.edit);
		const afterReplace = quotedScript.slice(0, replaced.edit.start) + replaced.edit.text + quotedScript.slice(replaced.edit.end);
		assert.equal((afterReplace.match(/<Script\b/g) ?? []).length, 1);
		assert.equal(extractScriptBlock(afterReplace)?.text, 'var y = 2;');

		// CDATA 안 문자열 `<!DOCTYPE`은 DOCTYPE 지시자로 오탐하지 않는다
		const cdataDoctype = '<FDL><Form id="F"><Script type="xscript5.1"><![CDATA[var s = "<!DOCTYPE html>";]]></Script></Form></FDL>';
		const okCdata = planScriptEdit(cdataDoctype, 'var s = "ok";');
		assert.ok(okCdata.edit);

		// 비-CDATA Script의 주석·엔티티는 원문 보호를 위해 읽기 전용
		const commentScript = '<FDL><Form id="F"><Script><!-- keep -->var a = 1;</Script></Form></FDL>';
		assert.ok(extractScriptBlock(commentScript)?.readonlyReason);
		assert.ok(planScriptEdit(commentScript, 'var a = 2;').error);

		// CRLF 문서에서 LF 편집 입력이 좁은 범위 교체로 변환되는지 검증
		const crlfDoc = '<FDL>\r\n  <Form id="A"/>\r\n</FDL>\r\n';
		const lfEdited = '<FDL>\n  <Form id="B"/>\n</FDL>\n';
		const sourcePlan = planSourceEdit(crlfDoc, lfEdited);
		assert.deepEqual(sourcePlan, { start: 19, end: 20, text: 'B' });

		const minimal = planMinimalReplace('abc123xyz', 'abc999xyz');
		assert.deepEqual(minimal, { start: 3, end: 6, text: '999' });
	});

	test('loadNexacroProject enforces service boundary, realpath, include_subdir, and allows ..name files', async () => {
		const fixtureForm = path.resolve('src/test/fixtures/Form_Sample.xfdl');
		const found = await findProjectRoot(fixtureForm);
		assert.ok(found);
		assert.equal(path.basename(found.xprjPath), 'sample.xprj');

		const project = await loadNexacroProject(found.xprjPath);
		assert.deepEqual(project.screenIds, ['Desktop_screen']);
		assert.deepEqual(project.appVariables.datasets, [{ id: 'gds_user', columns: ['USER_ID', 'LEVEL'] }]);
		assert.equal(reverseServiceUri(project, fixtureForm), 'Base::Form_Sample.xfdl');
		assert.equal(
			resolveServiceUri(project, 'lib::common.xjs'),
			path.resolve('src/test/fixtures/common.xjs'),
		);
		assert.equal(
			await resolveServiceUriSafe(project, 'lib::common.xjs'),
			path.resolve('src/test/fixtures/common.xjs'),
		);
		// 존재하지 않는 파일은 resolveServiceUriSafe가 거부
		assert.equal(await resolveServiceUriSafe(project, 'lib::missing.xjs'), undefined);
		// 상위 경로 탈출 차단
		assert.equal(resolveServiceUri(project, 'lib::../../package.json'), undefined);
		// include_subdir="false"이면 하위 폴더 경로도 정방향에서 차단
		assert.equal(resolveServiceUri(project, 'lib::sub/nested.xjs'), undefined);
		// 파일명이 `..`로 시작해도 같은 폴더 안 파일이면 허용
		assert.equal(resolveServiceUri(project, 'lib::..name.xjs'), path.resolve('src/test/fixtures/..name.xjs'));
	});

	test('pickPreferredSdk matches requested version from multi-SDK cache', () => {
		const sdks = [
			{ sdkPath: 'C:/sdk/25.0.0', nexacrolibPath: '', generatePath: '', version: '25.0.0.100' },
			{ sdkPath: 'C:/sdk/24.0.0', nexacrolibPath: '', generatePath: '', version: '24.0.0.1100' },
		];
		assert.equal(pickPreferredSdk(sdks, '24.0.0')?.version, '24.0.0.1100');
		assert.equal(pickPreferredSdk(sdks, 'Latest Version')?.version, '25.0.0.100');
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
      <Method name="addEventHandler" description="&amp;lt;b&amp;gt;&#xA;&quot;0&quot;">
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
		// The SDK escapes its help text up to twice.
		assert.equal(parsed.objects[0].methods[0].description, '<b>\n"0"');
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
