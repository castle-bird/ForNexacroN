import { open } from 'node:fs/promises';
import path from 'node:path';
import { isTag, type ChildNode } from 'domhandler';
import { designSelector, imageReference, imageUrls } from '../core/designResources';
import { parseXmlDom } from '../core/xfdl';
import { classNames, type XcssFile } from '../core/xcss';
import { resolveServiceUriSafe, type NexacroProject } from './xprj';

const imageTypes = new Map([
	['.png', 'png'], ['.jpg', 'jpeg'], ['.jpeg', 'jpeg'], ['.gif', 'gif'], ['.webp', 'webp'],
	['.svg', 'svg+xml'], ['.bmp', 'bmp'], ['.ico', 'x-icon'],
]);

export function designImageReferences(text: string, styles: readonly XcssFile[]): string[] {
	const refs = new Set<string>();
	const components = new Map<string, Set<string>[]>();
	const collectUrls = (value: string) => {
		for (const [, , ref] of value.matchAll(imageUrls)) {
			refs.add(ref);
		}
	};
	function collect(nodes: ChildNode[]) {
		for (const node of nodes) {
			if (!isTag(node) || ['Script', 'Objects', 'Bind'].includes(node.name)) {
				continue;
			}
			const { image, background, cssclass } = node.attribs;
			if (image) {
				refs.add(imageReference(image));
			}
			if (background) {
				collectUrls(background);
			}
			if (node.attribs.id) {
				const entries = components.get(node.name) ?? [];
				entries.push(new Set(classNames(cssclass)));
				components.set(node.name, entries);
			}
			collect(node.children);
		}
	}
	collect(parseXmlDom(text));
	for (const file of styles) {
		for (const { selectors, values } of file.rules) {
			if (selectors.some(selector => {
				const own = designSelector.exec(selector)?.[1];
				if (!own) {
					return false;
				}
				const [type, ...classes] = own.slice(1).split('.');
				return components.get(type)?.some(set => classes.every(name => set.has(name)));
			})) {
				for (const [name, value] of values) {
					if (name === 'background' || name === 'background-image') {
						collectUrls(value);
					}
				}
			}
		}
	}
	return [...refs].filter(ref => ref.includes('::') || ref.startsWith('theme://')).sort();
}

/** Read only named image files from the project's declared services. */
export async function readDesignImages(project: NexacroProject, refs: string[]): Promise<Record<string, string>> {
	const images: Record<string, string> = Object.create(null);
	for (const ref of refs) {
		const type = imageTypes.get(path.extname(ref).toLowerCase());
		if (!type) {
			continue;
		}
		const uri = ref.startsWith('theme://') ? project.themeId + '/' + ref.slice('theme://'.length) : ref;
		const file = await resolveServiceUriSafe(project, uri);
		if (!file) {
			continue;
		}
		try {
			const handle = await open(file, 'r');
			try {
				if ((await handle.stat()).isFile()) {
					images[ref] = 'data:image/' + type + ';base64,' + (await handle.readFile()).toString('base64');
				}
			} finally {
				await handle.close();
			}
		} catch {
			// A missing or replaced asset leaves the component's normal fallback visible.
		}
	}
	return images;
}
