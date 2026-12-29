import { planMinimalReplace, type TextEditPlan } from './xfdl';

export const toLf = (text: string) => text.replace(/\r\n/g, '\n');

/**
 * base에서 갈라진 local에 remote의 변경을 옮길 편집. 겹치지 않는 변경(맞닿은 것 포함)은 합치고,
 * 겹치거나 같은 자리에 서로 넣었으면 conflict로 알리고 remote 전체로 바꾸는 편집을 준다.
 */
export function planMerge(base: string, local: string, remote: string): { edit?: TextEditPlan; conflict: boolean } {
	const mine = planMinimalReplace(base, local);
	const theirs = planMinimalReplace(base, remote);
	if (!mine || !theirs || local === remote) {
		return { edit: local === remote ? undefined : theirs, conflict: false };
	}
	const sameInsertion = mine.start === mine.end && theirs.start === theirs.end && mine.start === theirs.start;
	if (theirs.end <= mine.start && !sameInsertion) {
		return { edit: theirs, conflict: false };
	}
	if (theirs.start >= mine.end && !sameInsertion) {
		const shift = mine.text.length - (mine.end - mine.start);
		return { edit: { ...theirs, start: theirs.start + shift, end: theirs.end + shift }, conflict: false };
	}
	return { edit: planMinimalReplace(local, remote), conflict: true };
}
