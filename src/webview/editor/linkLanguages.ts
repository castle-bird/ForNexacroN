import { completeFromList, type CompletionSource } from '@codemirror/autocomplete';
import { cssLanguage } from '@codemirror/lang-css';
import { javascriptLanguage } from '@codemirror/lang-javascript';
import { xml } from '@codemirror/lang-xml';
import { LanguageSupport } from '@codemirror/language';
import type { SqlDialect } from '../../core/codeOptions';
import { javaSupport } from './java';
import { mybatisCompletions } from './mybatis';
import { sqlFile, sqlOrXmlCompletion, xmlWithSql } from './sql';
import { skipExistingCloseTag, xmlLint } from './xmlSupport';

interface LinkLanguage {
	lang: LanguageSupport;
	complete: CompletionSource;
}

const NONE = completeFromList([]);
const withXml = ({ language, support }: LanguageSupport) => new LanguageSupport(language, [support, skipExistingCloseTag, xmlLint]);

/** 확장자로 편집기 언어를 고른다. MyBatis 매퍼가 아닌 XML에는 SQL 색을 칠하지 않는다 */
export function linkLanguage(file: string, text: string, dialect: SqlDialect): LinkLanguage {
	switch (/\.(\w+)$/.exec(file.toLowerCase())?.[1]) {
		case 'java': return { lang: javaSupport, complete: NONE };
		case 'sql': return sqlFile(dialect);
		case 'css': return { lang: new LanguageSupport(cssLanguage), complete: NONE };
		case 'js': return { lang: new LanguageSupport(javascriptLanguage), complete: NONE };
		default: return text.includes('<mapper')
			? { lang: withXml(xmlWithSql(dialect)), complete: sqlOrXmlCompletion(dialect, mybatisCompletions) }
			: { lang: withXml(xml()), complete: NONE };
	}
}
