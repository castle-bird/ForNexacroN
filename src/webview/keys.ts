/** 마지막으로 누른 자리(pointerdown 경로, Shadow DOM 안까지). 같은 키가 어디를 눌렀느냐에 따라 다를 때(F2: Outline은 id 바꾸기, 화면은 부모 고르기) */
let pressed: EventTarget[] = [];
window.addEventListener('pointerdown', e => { pressed = e.composedPath(); }, true);
export const lastPressedIn = (selector: string) => pressed.some(t => t instanceof Element && t.matches(selector));
