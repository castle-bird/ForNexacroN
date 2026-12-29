// From ForWebsquare5 2d25d28 (src/webview/ui/tree.tsx).

/** 끄는 동안 포인터 옆에 보이는 아이콘과 이름 */
export function setDragGhost(transfer: DataTransfer, icon: string, text: string) {
	const ghost = document.createElement('div');
	ghost.className = 'drag-ghost';
	ghost.append(Object.assign(document.createElement('span'), { className: `codicon codicon-${icon}` }), text);
	document.body.append(ghost);
	transfer.setDragImage(ghost, -8, -8);
	setTimeout(() => ghost.remove());
}
