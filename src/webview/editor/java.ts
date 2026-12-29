import { java, javaLanguage } from '@codemirror/lang-java';
import { LanguageSupport } from '@codemirror/language';
import { styleTags, tags as t } from '@lezer/highlight';

// @lezer/java는 @Override 같은 애너테이션 이름을 변수로 칠한다
const language = javaLanguage.configure({ props: [styleTags({
	'MarkerAnnotation Annotation': t.annotation,
	'MarkerAnnotation/Identifier Annotation/Identifier': t.annotation,
})] });
export const javaSupport = new LanguageSupport(language, java().support);
