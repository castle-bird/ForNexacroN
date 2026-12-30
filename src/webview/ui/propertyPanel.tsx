import { isFileUri } from '../../core/definition';
import type { MetaEnumValue } from '../../core/metainfoTypes';
import type { XcssFile } from '../../core/xcss';
import type { Component } from '../design/components';
import { mixedValue, propertyGroups, propertyProblem, sharedClasses, type CellContext, type PropertyField, type Target } from '../design/propertyModel';
import { renameProblem } from '../design/renameComponent';
import { openFile } from '../navigation';
import { SearchTable, type KvView } from './kvTable';
import { ValueCell } from './valueCell';

export function PropertyPanel({ target, targets, item, enums, files, view, setView, change, rename, cellContext }: {
	target: string;
	targets: Target[];
	/** Set while exactly one component is selected. */
	item?: Component;
	enums?: Record<string, MetaEnumValue[]>;
	files: readonly XcssFile[];
	view: KvView;
	setView: (view: KvView) => void;
	change: (values: Record<string, string | undefined>) => void;
	rename: (item: Component, id: string) => void;
	/** Set while the targets are Grid cells. */
	cellContext?: CellContext;
}) {
	function cell({ name, value, mixed, fallback, options }: PropertyField) {
		if (name === 'id' && item) {
			return <ValueCell label="id" value={value} validate={id => renameProblem(item, id)} commit={id => rename(item, id)} />;
		}
		const words = name === 'cssclass';
		const field = (
			<ValueCell label={name} value={value} placeholder={mixed ? mixedValue : fallback} words={words}
				options={words ? sharedClasses(files, targets) : options}
				validate={next => propertyProblem(name, next, targets)} commit={next => change({ [name]: next || undefined })} />
		);
		return name === 'url' && isFileUri(value) ? (
			<div className="value-cell">
				{field}
				<button type="button" className="icon script-btn codicon codicon-go-to-file" title="연결된 화면을 엽니다." aria-label="url 열기"
					onClick={() => openFile(value)} />
			</div>
		) : field;
	}

	return (
		<SearchTable hint="속성 검색" target={target} view={view} setView={setView}
			groups={propertyGroups(targets, enums, cellContext).map(group => ({
				name: group.name,
				rows: group.fields.map(field => ({
					name: field.name, text: field.value, set: !!field.value || field.mixed, description: field.description, cell: cell(field),
				})),
			}))} />
	);
}
