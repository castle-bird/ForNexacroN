import * as vscode from 'vscode';
import { readViewSettings, type ViewSettings } from '../core/viewSettings';

const key = 'for-nexacro-n.viewSettings';

/** Appearance settings shared by every open screen. */
export class ViewSettingsStore implements vscode.Disposable {
	private readonly changed = new vscode.EventEmitter<ViewSettings>();
	readonly onChange = this.changed.event;

	constructor(private readonly state: vscode.Memento) {}

	get(): ViewSettings {
		return readViewSettings(this.state.get(key));
	}

	async update(values: Partial<ViewSettings>): Promise<void> {
		await this.state.update(key, readViewSettings(values, this.get()));
		this.changed.fire(this.get());
	}

	dispose(): void {
		this.changed.dispose();
	}
}
