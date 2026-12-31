import type { MetaArgument } from '../../core/metainfoTypes';

function box(className: string, ...content: (string | Node)[]) {
	const node = document.createElement('div');
	node.className = className;
	node.append(...content);
	return node;
}

/** 코드 편집기의 설명 상자: 모양, 설명, 인자 */
export function helpDom({ title, body, args = [] }: { title: string; body?: string; args?: readonly MetaArgument[] }): HTMLElement {
	return box('ws-hover', box('ws-doc-sig', title), ...body ? [box('ws-doc-desc', body)] : [], ...args.map(({ name, type, description }) => {
		const badge = box('ws-doc-badge', name);
		const typeText = Object.assign(document.createElement('span'), { className: 'ws-doc-type', textContent: type ? ` ${type}` : '' });
		return box('ws-doc-param-item', badge, typeText, Object.assign(document.createElement('span'), { className: 'ws-doc-param-desc', textContent: ' ' + description }));
	}));
}
