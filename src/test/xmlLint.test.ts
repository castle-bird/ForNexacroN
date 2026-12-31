import assert from 'node:assert/strict';
import { findXmlProblem } from '../core/xmlLint';

suite('XML problems', () => {
	const check = (text: string) => {
		const problem = findXmlProblem(text);
		return problem && [text.slice(problem.from, problem.to), problem.message];
	};

	test('accepts forms with a declaration, CDATA and entities', () => {
		assert.equal(check('<?xml version="1.0" encoding="utf-8"?>\n<FDL><Form id="A" text="a &amp; b&#10;c"/><Script><![CDATA[a < 1 && b]]></Script><!-- <x> --></FDL>'), undefined);
		assert.equal(check('  \n'), undefined);
	});

	test('points at the first problem and says how to fix it', () => {
		assert.deepEqual(check('<a>\n<b>\n<c/>\n</a>'), ['>', '2번째 줄의 <b>을(를) 닫지 않았습니다.']);
		assert.deepEqual(check('<a><b></b>'), ['>', '1번째 줄의 <a>을(를) 닫지 않았습니다.']);
		assert.deepEqual(check('<a id="1" id="2"/>')?.[1], 'id 속성을 두 번 썼습니다.');
		assert.deepEqual(check('<a><![CDATA[&]]><b text="x & y"/></a>'), ['&', '&는 &amp;로 적어 주세요.']);
		assert.deepEqual(check('<a id=1/>')?.[1], '속성값을 따옴표로 감싸 주세요.');
		assert.deepEqual(check('<a id="1"b="2"/>')?.[1], '속성 사이를 띄어 주세요.');
		assert.match(check('<a id="1 b="2"/>')?.[1] ?? '', /속성/);
		assert.deepEqual(check('<a t="x&nbsp;y"/>')?.[1], '알 수 없는 문자 참조입니다. &는 &amp;로 적어 주세요.');
		for (const text of ['<a><![CDATA[ if (a && b) {', '<a><!-- a & b', '<?x href="?a=1&b=2"?><a><b></a>']) { assert.doesNotMatch(check(text)?.[1] ?? '', /&/, text); }
		assert.deepEqual(check('</a>')?.[1], '</a>의 여는 태그가 없습니다.');
	});
});
