import assert from 'node:assert/strict';
import { applyPlans } from '../core/designEdit';
import { newFormXml, stripBom } from '../core/xfdl';
import { planXfdlFormat } from '../core/xfdlFormat';

const format = (text: string) => {
	const edits = planXfdlFormat(text);
	return edits && applyPlans(text, edits);
};

suite('Source 포맷', () => {
	test('태그마다 줄을 나누고 깊이에 맞춰 들여쓴다', () => {
		const result = format('<?xml version="1.0"?><FDL><Form id="A">\n<Layouts><Layout>\n\n\n      <Button id="B" text="a > b"/><Tab id="T"></Tab> <!-- 메모 -->\n</Layout></Layouts></Form></FDL>\n');
		assert.equal(result, [
			'<?xml version="1.0"?>', '<FDL>', '  <Form id="A">', '    <Layouts>', '      <Layout>', '',
			'        <Button id="B" text="a > b"/>', '        <Tab id="T"></Tab> <!-- 메모 -->',
			'      </Layout>', '    </Layouts>', '  </Form>', '</FDL>', '',
		].join('\n'));
		assert.deepEqual(planXfdlFormat(result!), []);
	});

	test('Script, 글자 값, 주석 안의 공백은 그대로 둔다', () => {
		const script = '<Script type="xscript5.1"><![CDATA[\n   this.a = "<b>  </b>";\n\n\n]]></Script>';
		const row = '<Row><Col id="A">  x\n y </Col><Col id="B"> </Col><Col id="C">&#32;</Col></Row>';
		const comment = '<!-- 한 줄\n      두 줄 <a> -->';
		const result = format(`<FDL>${script}${row}\n${comment}<P xml:space="preserve"> <Q/></P><M>글 <N/></M></FDL>`)!;
		for (const part of [script, '<Col id="A">  x\n y </Col>', '<Col id="B"> </Col>', '<Col id="C">&#32;</Col>', comment,
			'<P xml:space="preserve"> <Q/></P>', '<M>글 <N/></M>']) {
			assert.ok(result.includes(part), part);
		}
		assert.match(result, /\n {2}<Row>\n {4}<Col id="A">/);
	});

	test('짝이 맞지 않는 태그가 있으면 바꾸지 않는다', () => {
		for (const text of ['<FDL><Form><A></Form></FDL>', '<FDL><Form/></B></FDL>', '<FDL><Form>', '<FDL><Form id="a></FDL>', '<FDL></FDL></A>']) {
			assert.equal(planXfdlFormat(text), undefined, text);
		}
	});

	test('Studio 형식으로 만든 화면은 바뀌지 않는다', () => {
		const xml = newFormXml('Main', 100, 100).replace(/\r\n/g, '\n');
		assert.deepEqual(planXfdlFormat(xml), []);
		assert.deepEqual(planXfdlFormat(stripBom(xml)), []);
	});
});
