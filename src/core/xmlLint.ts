import { SaxesParser } from 'saxes';

export interface XmlProblem { from: number; to: number; message: string }

/** saxes가 내는 영문 오류를 고칠 방법이 드러나는 말로 바꾼다. 없는 것은 원래 글을 쓴다 */
const MESSAGES: [RegExp, string][] = [
	[/^unmatched closing tag: (.+)\.$/, '</$1>의 여는 태그가 없습니다.'],
	[/^unclosed tag: (.+)$/, '<$1>을(를) 닫지 않았습니다.'],
	[/^duplicate attribute: (.+)\.$/, '$1 속성을 두 번 썼습니다.'],
	[/^(?:unquoted attribute value|value must be quoted)\.$/, '속성값을 따옴표로 감싸 주세요.'],
	[/^attribute without value\.$/, '속성에 값이 없습니다.'],
	[/^no whitespace between attributes\.$/, '속성 사이를 띄어 주세요.'],
	[/^disallowed character in (?:tag|attribute) name\.?$/, '태그나 속성 이름에 쓸 수 없는 글자입니다. 따옴표를 닫았는지 확인해 주세요.'],
	[/^disallowed character in closing tag\.$/, '닫는 태그에 쓸 수 없는 글자입니다.'],
	[/^disallowed character\.$/, '여기에 쓸 수 없는 글자입니다. <는 &lt;로 적어 주세요.'],
	[/^.*entity.*$/, '알 수 없는 문자 참조입니다. &는 &amp;로 적어 주세요.'],
	[/^(?:text data outside of root node|documents may contain only one root)\.$/, '가장 바깥 태그 밖에는 내용을 둘 수 없습니다.'],
	[/^document must contain a root element\.$/, '태그가 없습니다.'],
	[/^unexpected end\.$/, '문서가 중간에 끝났습니다.'],
];

/** `&`가 그대로 들어가도 되는 곳. 아직 닫지 않았으면 문서 끝까지다 */
const RAW = /<!\[CDATA\[(?:[^]*?\]\]>|[^]*$)|<!--(?:[^]*?-->|[^]*$)|<\?(?:[^]*?\?>|[^]*$)/g;

/** 엔티티가 아닌 `&`. 파서는 `;`를 찾느라 문서 끝에서야 오류를 낸다 */
const bareAmpersand = (text: string) =>
	text.replace(RAW, part => ' '.repeat(part.length)).search(/&(?!#?[\w.:-]+;)/);

/** XML 형식 오류. 첫 오류 뒤로는 어긋난 결과라 하나만 돌려준다 */
export function findXmlProblem(text: string): XmlProblem | undefined {
	if (!text.trim()) {
		return undefined;
	}
	const parser = new SaxesParser();
	/** 아직 닫지 않은 태그 */
	const open: { name: string; line: number }[] = [];
	/** 방금 닫힌 태그. 짝이 다른 닫는 태그는 안쪽 태그부터 닫으며 오류를 낸다 */
	let closed: typeof open[number] | undefined;
	let problem: XmlProblem | undefined;
	parser.on('opentagstart', ({ name }) => { open.push({ name, line: parser.line }); });
	parser.on('closetag', () => { closed = open.pop(); });
	parser.on('error', ({ message }) => {
		if (problem) { return; }
		const raw = message.replace(/^(?:.*?:)?\d+:\d+: /, '');
		const unclosed = raw === 'unexpected close tag.' ? closed : raw.startsWith('unclosed tag') ? open.at(-1) : undefined;
		const known = MESSAGES.find(([pattern]) => pattern.test(raw));
		const stopped = Math.max(0, Math.min(parser.position, text.length) - 1);
		const found = bareAmpersand(text);
		const ampersand = found >= 0 && found <= stopped;
		const at = ampersand ? found : stopped;
		problem = {
			from: at, to: Math.min(at + 1, text.length),
			message: ampersand ? '&는 &amp;로 적어 주세요.' : unclosed ? `${unclosed.line}번째 줄의 <${unclosed.name}>을(를) 닫지 않았습니다.` : known ? raw.replace(...known) : raw,
		};
	});
	parser.write(text).close();
	return problem;
}
