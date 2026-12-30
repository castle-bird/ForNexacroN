import assert from 'node:assert/strict';
import { mapperStatements } from '../core/sqlExtract';
import { applyMapperTables, extractMapperTables } from '../core/sqlTables';
import { emptyTables } from '../core/tables';

const mapper = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><mapper namespace="com.example.UserMapper">${body}</mapper>`;
const sqlOf = (body: string) => mapperStatements(mapper(body)).map(({ crud, sql }) => [crud, sql.replace(/\s+/g, ' ')]);

const MAPPER_XML = mapper(`
	<sql id="activeOnly">AND u.USE_YN = 'Y'</sql>
	<select id="selectUserList" resultType="map">
		WITH active_dept AS (SELECT DEPT_CD FROM TB_DEPT WHERE USE_YN = 'Y')
		SELECT u.USER_ID, u.USER_NM, d.DEPT_NM, TO_CHAR(SYSDATE, 'YYYYMMDD') AS TODAY
		FROM TB_USER u
		INNER JOIN TB_DEPT d ON u.DEPT_CD = d.DEPT_CD
		INNER JOIN active_dept ad ON d.DEPT_CD = ad.DEPT_CD
		<where>
			<include refid="activeOnly"/>
			<if test="userNm != null">AND u.USER_NM LIKE '%' || #{userNm} || '%'</if>
			<if test="ids != null">
				AND u.USER_ID IN <foreach collection="ids" item="id" open="(" close=")" separator=",">#{id}</foreach>
			</if>
		</where>
	</select>
	<select id="selectWithCommaJoin" resultType="map">
		SELECT u.USER_ID, r.ROLE_NM FROM TB_USER u, TB_ROLE r WHERE u.ROLE_CD = r.ROLE_CD(+) AND ROWNUM &lt;= 10
	</select>
	<select id="selectNow" resultType="string">SELECT SYSDATE FROM DUAL</select>
	<insert id="insertUser">
		<selectKey keyProperty="userId" resultType="string" order="BEFORE">SELECT SEQ_USER.NEXTVAL FROM DUAL</selectKey>
		INSERT INTO TB_USER (USER_ID, USER_NM, DEPT_CD) VALUES (#{userId}, #{userNm}, #{deptCd})
	</insert>
	<update id="updateUser">
		UPDATE TB_USER <set><if test="userNm != null">USER_NM = #{userNm},</if> MOD_DT = SYSDATE,</set> WHERE USER_ID = #{userId}
	</update>
	<delete id="deleteRole">DELETE FROM TB_ROLE WHERE ROLE_CD = #{roleCd}</delete>
	<update id="mergeAudit">
		MERGE INTO TB_AUDIT a USING (SELECT USER_ID FROM TB_USER) u ON (a.USER_ID = u.USER_ID)
		WHEN MATCHED THEN UPDATE SET a.CNT = a.CNT + 1
		WHEN NOT MATCHED THEN INSERT (USER_ID, CNT) VALUES (u.USER_ID, 1)
	</update>`);

suite('MyBatis SQL tables', () => {
	test('flattens dynamic tags into one valid statement', () => {
		assert.deepEqual(sqlOf(`
			<resultMap id="m" type="map"><constructor><idArg column="ID"/></constructor></resultMap>
			<sql id="cols">ID, <include refid="more"/></sql><sql id="more">NM</sql><sql id="loop"><include refid="loop"/></sql>
			<select id="s"><bind name="p" value="1"/>SELECT <include refid="cols"/><include refid="loop"/><include refid="gone"/> FROM T
				<where><if test="a">AND A = #{a}</if><choose><when test="b">AND B = 1</when><otherwise>AND C = 2</otherwise></choose></where></select>
			<update id="u">UPDATE T <set>A = #{a},</set> WHERE ID IN <foreach collection="ids" open="(" close=")">#{id}</foreach></update>
			<delete id="d">DELETE FROM T <trim prefix="WHERE" prefixOverrides="AND |OR ">OR ID = 1</trim></delete>
			<insert id="empty"> </insert>`), [
			['R', "SELECT ID, NM FROM T WHERE A = '1'AND B = 1"],
			['U', "UPDATE T SET A = '1' WHERE ID IN ('1')"],
			['D', 'DELETE FROM T WHERE ID = 1'],
		]);
	});

	test('cleans parameters, comments and Oracle syntax without touching strings', () => {
		assert.deepEqual(sqlOf(`
			<select id="a">SELECT '--', '/*x*/', '#{p}' /* c */ FROM \${schema}.T -- tail
				ORDER BY \${sort};</select>
			<select id="b">SELECT ID FROM (SELECT ID FROM T START WITH F(1) = 1 CONNECT BY PRIOR ID = "p)id" ORDER SIBLINGS BY ID) A, B WHERE A.ID = B.ID(+)</select>`), [
			['R', "SELECT '--', '/*x*/', 'p' FROM _param.T ORDER BY _param"],
			['R', 'SELECT ID FROM (SELECT ID FROM T ORDER BY ID) A, B WHERE A.ID = B.ID'],
		]);
	});

	test('keeps columns that start with a SQL keyword', async () => {
		const { tables } = await extractMapperTables([mapper('<select id="s">SELECT USER_ID, ORDER_NO, GROUP_CD, SET_YN, FROM_DT, FROM TB_ORDER</select>')], 'oracle');
		assert.deepEqual(tables, [{ name: 'TB_ORDER', crud: ['R'], columns: ['USER_ID', 'ORDER_NO', 'GROUP_CD', 'SET_YN', 'FROM_DT'] }]);
	});

	test('extracts tables, CRUD, columns and joins, without CTEs and pseudo tables', async () => {
		const result = await extractMapperTables([MAPPER_XML], 'oracle');
		assert.deepEqual([result.parsed, result.failed], [7, 0]);
		assert.deepEqual(result.tables.map(({ name, crud }) => [name, crud.join('')]).sort(), [
			['TB_AUDIT', 'CU'], ['TB_DEPT', 'R'], ['TB_ROLE', 'RD'], ['TB_USER', 'CRU'],
		]);
		const columns = result.tables.find(({ name }) => name === 'TB_USER')!.columns;
		assert.ok(columns.includes('USER_ID') && columns.includes('USER_NM'));
		assert.ok(!columns.some(name => /sysdate|rownum/i.test(name)));
		assert.deepEqual(result.joins.map(({ from, to, label }) => `${from}>${to}:${label}`).sort(), [
			'TB_USER>TB_DEPT:DEPT_CD', 'TB_USER>TB_ROLE:ROLE_CD',
		]);
	});

	test('reads hierarchical queries, MERGE variants and joins with different or shared column names', async () => {
		const result = await extractMapperTables([mapper(`
			<select id="tree">SELECT a.id, b.name FROM (SELECT id FROM dept START WITH ABS(1) = 1 CONNECT BY PRIOR id = parent_id) a JOIN emp b ON a.id = b.dept_id</select>
			<update id="merge">MERGE INTO SCM.STOCK s USING STOCK_IF i ON (s.ID = i.ID) WHEN MATCHED THEN UPDATE SET s.Q = i.Q DELETE WHERE s.Q = 0</update>
			<select id="on">SELECT 1 FROM ord o LEFT JOIN cust c ON o.cust_no = c.id</select>
			<select id="using">SELECT 1 FROM ord JOIN item USING (item_id)</select>
			<select id="bad">SELECT FROM WHERE (</select>`)], 'oracle');
		assert.equal(result.failed, 1);
		assert.deepEqual(result.tables.map(({ name, crud }) => `${name}:${crud.join('')}`).sort(),
			['SCM.STOCK:UD', 'STOCK_IF:R', 'cust:R', 'dept:R', 'emp:R', 'item:R', 'ord:R']);
		assert.deepEqual(result.joins, [{ from: 'ord', to: 'cust', label: 'cust_no = id' }, { from: 'ord', to: 'item', label: 'item_id' }]);
	});

	test('uses the parser of the configured dialect', async () => {
		const names = async (sql: string, dialect: 'mysql' | 'mariadb' | 'mssql' | 'sqlite') => {
			const { tables, failed } = await extractMapperTables([mapper(`<select id="s">${sql}</select>`)], dialect);
			return [failed, ...tables.map(({ name }) => name)];
		};
		assert.deepEqual(await names('SELECT `u`.`id` FROM `users` u LIMIT 10', 'mysql'), [0, 'users']);
		assert.deepEqual(await names('SELECT `u`.`id` FROM `users` u', 'mariadb'), [0, 'users']);
		assert.deepEqual(await names('SELECT TOP 5 u.id FROM [dbo].[Users] u', 'mssql'), [0, 'dbo.Users']);
		assert.deepEqual(await names('SELECT id FROM users LIMIT 1', 'sqlite'), [0, 'users']);
	});

	test('merges into the ERD without losing positions, notes or columns', async () => {
		const extracted = await extractMapperTables([MAPPER_XML], 'oracle');
		const base = {
			...emptyTables(),
			tables: [{
				id: 'user', name: 'tb_user', desc: '사용자', crud: ['R' as const, 'D' as const],
				columns: [{ id: 'c1', name: 'user_id', desc: '아이디', type: 'VARCHAR(20)', pk: true }, { id: 'c2', name: 'MEMO', desc: '', type: '', pk: false }],
				keysOnly: true, color: 'blue' as const, x: 100, y: 120,
			}],
		};
		let sequence = 0;
		const makeId = () => `id-${++sequence}`;
		const { data, added, updated, linksAdded, ids } = applyMapperTables(base, extracted, makeId);
		assert.deepEqual([added, updated, linksAdded, ids.length], [3, 1, 2, 4]);
		const [user, ...others] = data.tables;
		assert.deepEqual({ ...user, columns: user.columns.slice(0, 2) }, { ...base.tables[0], crud: ['C', 'R', 'U', 'D'] });
		assert.ok(user.columns.some(({ name }) => name === 'USER_NM'));
		assert.equal(user.columns.filter(({ name }) => /^user_id$/i.test(name)).length, 1);
		assert.ok(others.every(({ x }) => x > 100 + 240), 'new tables go to the right');

		const again = applyMapperTables(data, extracted, makeId);
		assert.equal(again.data, data);
		assert.deepEqual([again.added, again.updated, again.linksAdded], [0, 0, 0]);
	});
});
