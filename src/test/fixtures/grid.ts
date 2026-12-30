import assert from 'node:assert/strict';
import { parseGridModel, resolveFormat } from '../../core/gridModel';

export const path = [0, 0, 0, 0];
export const wrap = (grid: string) => '\uFEFF<FDL><Form><Layouts><Layout><!-- Grid -->' +
	grid + '</Layout></Layouts><Script><![CDATA[<Grid/>]]></Script></Form></FDL>';

export const grid = (xml: string) => {
	const model = parseGridModel(xml, path);
	assert.ok(model);
	return model;
};
export const active = (xml: string) => {
	const selected = resolveFormat(grid(xml));
	assert.ok(selected);
	return selected;
};
