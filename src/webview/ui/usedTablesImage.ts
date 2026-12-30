// From ForWebsquare5 2d25d28 (src/webview/ui/usedTablesDiagram.tsx).
import { getNodesBounds } from '@xyflow/react';
import { toPng } from 'html-to-image';
import { post } from '../host';
import { notifyError } from '../store';
import type { FlowNode } from './usedTablesModel';

const PADDING = 32;
const SVG_STYLES = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'vector-effect'];

/** html-to-image 1.11.13은 SVG 안쪽의 CSS를 옮기지 않아 도형이 검게 나오고 선이 사라진다. 찍는 동안만 계산된 값을 직접 적고, 되돌리는 함수를 준다 */
function inlineSvgStyles(view: HTMLElement) {
	const shapes = [...view.querySelectorAll<SVGElement>('svg *')].map(el => {
		const computed = getComputedStyle(el);
		return { el, before: el.style.cssText, values: SVG_STYLES.map(name => [name, computed.getPropertyValue(name)]) };
	});
	shapes.forEach(({ el, values }) => values.forEach(([name, value]) => el.style.setProperty(name, value)));
	return () => shapes.forEach(({ el, before }) => { el.style.cssText = before; });
}

/** 그림 전체를 PNG로 만든다. 저장 위치는 확장이 묻는다 */
export async function saveDiagramImage(view: HTMLElement, nodes: FlowNode[]) {
	const bounds = getNodesBounds(nodes), width = Math.ceil(bounds.width + PADDING * 2), height = Math.ceil(bounds.height + PADDING * 2);
	// 고른 표시와 흐림이 서서히 풀리는 동안 찍지 않는다
	await Promise.allSettled(view.getAnimations({ subtree: true }).map(animation => animation.finished));
	const restore = inlineSvgStyles(view);
	try {
		// 웹뷰 보안 정책(CSP)이 글꼴 파일 가져오기를 막으므로 글꼴은 넣지 않는다(설치된 글꼴로 그림)
		const dataUrl = await toPng(view, {
			backgroundColor: getComputedStyle(document.body).backgroundColor, width, height, pixelRatio: 2, skipFonts: true,
			style: { width: `${width}px`, height: `${height}px`, transform: `translate(${PADDING - bounds.x}px, ${PADDING - bounds.y}px) scale(1)` },
			// 연결점·크기 손잡이, 빈 칸 안내 글자, 아이콘(글꼴을 안 넣어 빈 네모가 됨)은 뺀다
			filter: el => !(el instanceof Element && el.matches('.react-flow__handle, .react-flow__resize-control, .placeholder, .codicon')),
		});
		post({ type: 'saveTablesImage', dataUrl });
	} catch (error) {
		notifyError(error, 'ERD 이미지를 만들지 못했습니다.');
	} finally {
		restore();
	}
}
