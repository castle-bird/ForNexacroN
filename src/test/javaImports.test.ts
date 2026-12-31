import assert from 'node:assert/strict';
import { applyPlans } from '../core/designEdit';
import { missingImportsEdit } from '../core/javaImports';

const BODY = 'public class A {\n    List<String> x;\n}\n';
const add = (text: string, organized: string) => {
	const edit = missingImportsEdit(text, organized);
	return edit && applyPlans(text, [edit]);
};

suite('Missing Java imports', () => {
	test('adds only what is missing after the last import and keeps unused ones and their order', () => {
		const text = `package a;\n\nimport java.util.Map;\nimport b.Unused;\n\n${BODY}`;
		assert.equal(add(text, `package a;\n\nimport java.util.List;\nimport java.util.Map;\n\n${BODY}`),
			`package a;\n\nimport java.util.Map;\nimport b.Unused;\nimport java.util.List;\n\n${BODY}`);
	});

	test('without imports goes after the package, or to the top', () => {
		assert.equal(add(`package a;\n\n${BODY}`, `package a;\n\nimport java.util.List;\n\n${BODY}`), `package a;\n\nimport java.util.List;\n\n${BODY}`);
		assert.equal(add(BODY, `import static x.Y.z;\n\n${BODY}`), `import static x.Y.z;\n\n${BODY}`);
	});

	test('changes nothing when nothing is missing, and keeps CRLF', () => {
		const text = `import java.util.List;\n\n${BODY}`;
		assert.equal(add(text, `import  java.util.List;\n\n${BODY}`), undefined, 'only the spacing differs');
		assert.equal(add(text, BODY), undefined, 'a removed import is not taken over');
		assert.equal(add('package a;\r\n\r\nclass A {}\r\n', 'package a;\r\n\r\nimport x.Y;\r\nimport x.Z;\r\n\r\nclass A {}\r\n'),
			'package a;\r\n\r\nimport x.Y;\r\nimport x.Z;\r\n\r\nclass A {}\r\n');
	});
});
