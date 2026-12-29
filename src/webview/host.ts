import type { ToExtension } from '../core/protocol';

declare function acquireVsCodeApi(): { postMessage(message: ToExtension): void };

const api = acquireVsCodeApi();

export function post(message: ToExtension) {
	api.postMessage(message);
}
