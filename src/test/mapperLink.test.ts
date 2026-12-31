import assert from 'node:assert/strict';
import { isLikelyJavaMapper, javaHitAt, lineColAt, parseJavaMapper, parseXmlMapper, xmlHitAt } from '../core/mapperLink';
import { inSqlComment } from '../core/sqlCompletion';

const JAVA = `package sample.user;
@Mapper
public interface UserStore {
	// User selectOld();
	@Select("select 1") User selectUser(@Param("id") String id);
	default int helper() { return selectUser("x").size(); }
}`;
const XML = `<?xml version="1.0"?>
<!-- <mapper namespace="old"><select id="old"/></mapper> -->
<mapper namespace="sample.user.UserStore">
	<select id="selectUser" resultType="User"><![CDATA[ select '<select id="fake">' ]]></select>
	<insert id="insertUser"><selectKey keyProperty="id">select 1</selectKey></insert>
</mapper>`;

suite('MyBatis Mapper ↔ XML', () => {
	test('reads interface methods and statement ids outside comments and CDATA', () => {
		const java = parseJavaMapper(JAVA)!;
		assert.equal(java.fqcn, 'sample.user.UserStore');
		assert.deepEqual(java.methods.map(m => m.name), ['selectUser', 'helper']);
		const xml = parseXmlMapper(XML)!;
		assert.equal(xml.namespace.name, 'sample.user.UserStore');
		assert.deepEqual(xml.statements.map(s => s.name), ['selectUser', 'insertUser']);
		assert.equal(XML.slice(xml.statements[0].at).startsWith('selectUser"'), true);
	});

	test('jumps only from names', () => {
		assert.deepEqual(javaHitAt(JAVA, JAVA.indexOf('selectUser(') + 3)?.target, { fqcn: 'sample.user.UserStore', id: 'selectUser' });
		assert.deepEqual(javaHitAt(JAVA, JAVA.indexOf('UserStore') + 1)?.target, { fqcn: 'sample.user.UserStore' });
		assert.equal(javaHitAt(JAVA, JAVA.indexOf('String id')), undefined);
		assert.deepEqual(xmlHitAt(XML, XML.indexOf('insertUser'))?.target, { fqcn: 'sample.user.UserStore', id: 'insertUser' });
		assert.equal(xmlHitAt(XML, XML.indexOf('resultType')), undefined);
	});

	test('recognizes mappers and CRLF positions', () => {
		assert.equal(isLikelyJavaMapper(JAVA), true);
		assert.equal(isLikelyJavaMapper('interface UserService { void a(); }'), false);
		assert.equal(isLikelyJavaMapper('interface UserDao { void a(); }'), true);
		assert.deepEqual(lineColAt('a\r\nbc\r\nd', 5), { line: 1, ch: 2 });
	});

	test('knows SQL comments from text that only looks like one', () => {
		const at = (sql: string) => inSqlComment(`<select>${sql}`, 8 + sql.length);
		assert.deepEqual(['select 1 -- no', '/* open\n sel', 'a -- b\n sel', "'--' sel", '/* a */ sel', '<!-- -- --> sel'].map(at), [true, true, false, false, false, false]);
	});
});
