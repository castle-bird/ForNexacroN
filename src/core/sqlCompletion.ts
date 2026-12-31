// From ForWebsquare5 v1.32.4 (src/core/sqlCompletion.ts). SQL 키워드 자동완성은 웹뷰(editor/sql.ts)가 맡는다

const stripXmlComments = (text: string) => text.replace(/<!--[\s\S]*?-->/g, comment => comment.includes('\n') ? '\n' : '');

/** 매퍼 XML의 offset이 SQL 주석 안인지: 같은 줄의 -- 뒤(문자열·XML 주석 안 -- 는 빼고), 아직 안 닫은 /* 뒤 */
export function inSqlComment(xml: string, offset: number): boolean {
	const before = stripXmlComments(xml.slice(0, offset));
	const line = before.slice(before.lastIndexOf('\n') + 1).replace(/'[^']*'/g, '');
	return line.includes('--') || before.lastIndexOf('/*') > before.lastIndexOf('*/');
}
