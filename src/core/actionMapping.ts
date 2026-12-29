// transaction URL → Spring Controller 메서드. Java 서버 없이 @lezer/java CST에서 매핑 애너테이션을 읽는다
import { parser as javaParser } from '@lezer/java';
import type { SyntaxNode } from '@lezer/common';

export interface ActionMapping {
	/** 클래스 경로 + 메서드 경로 */
	path: string;
	className: string;
	method: string;
	/** HTTP 메서드. 비어 있으면 모두 받는다 */
	verbs: string[];
	/** 메서드 이름 자리(0부터 줄·글자) */
	line: number;
	ch: number;
	/** `@ParamDataSet(name = "...")` */
	inputs: string[];
	/** 본문의 `addDataSet("...")` */
	outputs: string[];
}

const VERB_OF: Record<string, string> = {
	GetMapping: 'GET', PostMapping: 'POST', PutMapping: 'PUT', DeleteMapping: 'DELETE', PatchMapping: 'PATCH',
};
const TYPE_DECLS = new Set(['ClassDeclaration', 'InterfaceDeclaration', 'RecordDeclaration']);
const TYPE_BODIES = new Set(['ClassBody', 'InterfaceBody', 'RecordBody']);

function annotationName(node: SyntaxNode, text: string): string {
	const nameNode = node.getChild('Identifier') ?? node.getChild('ScopedIdentifier');
	return nameNode ? text.slice(nameNode.from, nameNode.to).replace(/\s+/g, '').split('.').pop() ?? '' : '';
}

function unquoteJavaString(raw: string): string {
	try {
		return JSON.parse(raw) as string;
	} catch {
		return raw.slice(1, -1).replace(/\\(["\\])/g, '$1');
	}
}

/** 문자열 값들. 이어 붙인 문자열("a" + "b")은 하나로 합친다 */
function collectStrings(node: SyntaxNode, text: string, out: string[] = []): string[] {
	if (node.name === 'StringLiteral') {
		out.push(unquoteJavaString(text.slice(node.from, node.to)));
	} else if (node.name === 'BinaryExpression') {
		const parts: string[] = [];
		for (let child = node.firstChild; child; child = child.nextSibling) {
			collectStrings(child, text, parts);
		}
		out.push(parts.join(''));
	} else {
		for (let child = node.firstChild; child; child = child.nextSibling) {
			collectStrings(child, text, out);
		}
	}
	return out;
}

function annotationsOf(decl: SyntaxNode): SyntaxNode[] {
	const mods = decl.getChild('Modifiers');
	return mods ? [...mods.getChildren('Annotation'), ...mods.getChildren('MarkerAnnotation')] : [];
}

/** 애너테이션 인자 값 노드: 이름이 names에 있는 것, 이름 없이 적은 값은 `value` */
function argumentNodes(annotation: SyntaxNode, text: string, names: string[]): SyntaxNode[] {
	const args = annotation.getChild('AnnotationArgumentList');
	if (!args) {
		return [];
	}
	const pairs = args.getChildren('ElementValuePair');
	if (!pairs.length) {
		return names.includes('value') ? [args] : [];
	}
	return pairs.filter(pair => {
		const key = pair.getChild('Identifier');
		return key && names.includes(text.slice(key.from, key.to));
	});
}

function mappingsOf(decl: SyntaxNode, text: string): Array<{ path: string; verbs: string[] }> {
	return annotationsOf(decl).flatMap(annotation => {
		const name = annotationName(annotation, text);
		if (name !== 'RequestMapping' && !VERB_OF[name]) {
			return [];
		}
		const verbs = VERB_OF[name] ? [VERB_OF[name]] : argumentNodes(annotation, text, ['method'])
			.flatMap(node => text.slice(node.from, node.to).match(/\b(?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/g) ?? []);
		const paths = argumentNodes(annotation, text, ['value', 'path']).flatMap(node => collectStrings(node, text));
		return (paths.length ? paths : ['']).map(path => ({ path, verbs }));
	});
}

function paramDatasets(method: SyntaxNode, text: string): string[] {
	return (method.getChild('FormalParameters')?.getChildren('FormalParameter') ?? [])
		.flatMap(annotationsOf)
		.filter(annotation => annotationName(annotation, text) === 'ParamDataSet')
		.flatMap(annotation => argumentNodes(annotation, text, ['name', 'value']))
		.flatMap(node => collectStrings(node, text));
}

const join = (a: string, b: string) => `/${[a, b].map(p => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`;

/** Java 원문에서 요청 경로가 붙은 메서드들. 클래스(중첩 클래스 포함) 경로를 앞에 붙인다 */
export function parseMappings(java: string): ActionMapping[] {
	const starts = [0];
	for (let i = java.indexOf('\n'); i >= 0; i = java.indexOf('\n', i + 1)) {
		starts.push(i + 1);
	}
	const place = (offset: number) => {
		let lo = 0;
		let hi = starts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (starts[mid] <= offset) { lo = mid; } else { hi = mid - 1; }
		}
		return { line: lo, ch: offset - starts[lo] };
	};
	const out: ActionMapping[] = [];
	const visitType = (typeNode: SyntaxNode, outer: Array<{ path: string; verbs: string[] }>) => {
		const own = mappingsOf(typeNode, java);
		const prefixes = own.length
			? outer.flatMap(o => own.map(m => ({ path: join(o.path, m.path), verbs: m.verbs.length ? m.verbs : o.verbs })))
			: outer;
		const nameNode = typeNode.getChild('Definition');
		const className = nameNode ? java.slice(nameNode.from, nameNode.to) : '';
		let body = typeNode.firstChild;
		while (body && !TYPE_BODIES.has(body.name)) {
			body = body.nextSibling;
		}
		for (let member = body?.firstChild; member; member = member.nextSibling) {
			if (TYPE_DECLS.has(member.name)) {
				visitType(member, prefixes);
				continue;
			}
			const def = member.name === 'MethodDeclaration' ? member.getChild('Definition') : null;
			const mappings = def ? mappingsOf(member, java) : [];
			if (!def || !mappings.length) {
				continue;
			}
			const shared = {
				className,
				method: java.slice(def.from, def.to),
				...place(def.from),
				inputs: paramDatasets(member, java),
				outputs: [...java.slice(def.to, member.to).matchAll(/\baddDataSet\s*\(\s*"([^"]+)"/g)].map(m => m[1]),
			};
			for (const prefix of prefixes) {
				for (const mapping of mappings) {
					out.push({ ...shared, path: join(prefix.path, mapping.path), verbs: mapping.verbs.length ? mapping.verbs : prefix.verbs });
				}
			}
		}
	};
	const root = javaParser.parse(java).topNode;
	for (let child = root.firstChild; child; child = child.nextSibling) {
		if (TYPE_DECLS.has(child.name)) {
			visitType(child, [{ path: '', verbs: [] }]);
		}
	}
	return out;
}

const EXTENSION = /\.[A-Za-z]\w*$/;

/** `prefix::path`를 `<Service url>`과 합치고 주소·쿼리·확장자(`.do` 등)를 뗀 요청 경로. 서비스 주소가 상대 경로면 `./`·`../`를 정리한다 */
export function transactionPath(url: string, serviceUrl = ''): string {
	const at = url.indexOf('::');
	const path = at < 0 ? url : `${serviceUrl.replace(/[?#].*$/, '')}/${url.slice(at + 2)}`;
	const segments: string[] = [];
	for (const segment of path.trim().replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/[?#].*$/, '').split(/[\\/]+/)) {
		if (segment === '..') {
			segments.pop();
		} else if (segment && segment !== '.') {
			segments.push(segment);
		}
	}
	return `/${segments.join('/')}`.replace(EXTENSION, '');
}

/** 매핑 경로를 조각으로 나눈다. `{id:[^/]{2}}`처럼 중괄호 안의 `/`·`}`는 조각을 나누거나 변수를 끝내지 않는다 */
function splitMapping(mapping: string): string[][] {
	const segments: string[][] = [['']];
	let depth = 0;
	for (let i = 0; i < mapping.length; i++) {
		const segment = segments[segments.length - 1];
		const char = mapping[i];
		if (!depth && char === '/') {
			segments.push(['']);
			continue;
		}
		if (char === '{' && !depth++) {
			segment.push('');
		}
		segment[segment.length - 1] += depth && char === '\\' ? char + (mapping[++i] ?? '') : char;
		if (char === '}' && depth && !--depth) {
			segment.push('');
		}
	}
	return segments.map(parts => parts.filter(Boolean)).filter(parts => parts.length);
}

/** `{이름:정규식}`의 정규식. Java에만 있는 문법이면 JS에서 뜻이 달라지므로 제약 없는 변수로 본다 */
function variablePattern(part: string): string {
	const constraint = /^\{[^:{}]*:(.+)\}$/s.exec(part)?.[1];
	if (!constraint || /&&|\\[1-9]|\(\?<\w/.test(constraint)) {
		return '[^/]+';
	}
	try {
		new RegExp(constraint, 'u');
		return `(?:${constraint})`;
	} catch {
		return '[^/]+';
	}
}

function segmentPattern(parts: string[]): RegExp {
	return new RegExp(`^${parts.map((part, index) => part.startsWith('{')
		? variablePattern(parts[index - 1]?.endsWith('$') ? '{}' : part)
		: (parts[index + 1]?.startsWith('{') ? part.replace(/\$$/, '') : part)
			.replace(/[.+?^$()|[\]\\{}]/g, '\\$&').replaceAll('*', '[^/]*')).join('')}$`, 'u');
}

function matchSegments(target: string[], pattern: string[][]): boolean {
	if (!pattern.length) {
		return !target.length;
	}
	if (pattern[0].join('') === '**') {
		return matchSegments(target, pattern.slice(1)) || (target.length > 0 && matchSegments(target.slice(1), pattern));
	}
	return target.length > 0 && segmentPattern(pattern[0]).test(target[0]) && matchSegments(target.slice(1), pattern.slice(1));
}

/**
 * 요청 경로가 매핑에 맞는 정도(클수록 잘 맞음, 0은 아님). 글자가 그대로 맞은 조각이 많을수록,
 * 앞에서 건너뛴 조각(컨텍스트 경로)이 적을수록 높다. `{변수}`·`*`는 한 조각, `**`는 여러 조각
 */
export function matchAction(action: string, mapping: string): number {
	const target = action.split('/').filter(Boolean);
	const full = splitMapping(mapping);
	if (!full.length) {
		return 0;
	}
	// action은 확장자를 이미 뗐다. 매핑은 적은 그대로(`/list.v2`)와 확장자를 뗀 것(`/list.do`)을 모두 본다
	const last = full[full.length - 1];
	const stripped = [...full.slice(0, -1), [...last.slice(0, -1), last[last.length - 1].replace(EXTENSION, '')]];
	const literals = full.filter(parts => !/[{*]/.test(parts.join(''))).length;
	for (let skipped = 0; skipped < target.length; skipped++) {
		const rest = target.slice(skipped);
		if (matchSegments(rest, full) || matchSegments(rest, stripped)) {
			return literals || !skipped ? 1 + literals * 100 + 99 - Math.min(skipped, 99) : 0;
		}
	}
	return 0;
}

/** transaction의 Dataset 인자(`"in=ds0:U in2=ds1"`)에서 서버 쪽 이름. 입력은 `서버=화면`, 출력은 `화면=서버` */
export function serverDatasets(spec: string | undefined, side: 'in' | 'out'): string[] {
	return (spec ?? '').split(/[\s,]+/).map(pair => {
		const [left, right] = pair.split('=');
		return (side === 'in' ? left : right ?? '').replace(/:.*$/, '');
	}).filter(Boolean);
}

/** 같은 경로의 후보 중 Dataset 이름이 많이 겹치고 POST를 받는 메서드일수록 높다 */
export function datasetScore(mapping: ActionMapping, inputs: readonly string[], outputs: readonly string[]): number {
	const known = new Set([...mapping.inputs, ...mapping.outputs]);
	return inputs.filter(name => mapping.inputs.includes(name)).length * 4
		+ outputs.filter(name => known.has(name)).length * 2
		+ (!mapping.verbs.length || mapping.verbs.includes('POST') ? 1 : 0);
}
