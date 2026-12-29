import * as vscode from 'vscode';
import { defaultViewSettings, type ViewSettings } from '../core/viewSettings';

const key = 'for-nexacro-n.viewSettings';

/** Appearance settings shared by every open screen. */
export class ViewSettingsStore implements vscode.Disposable {
	private readonly changed = new vscode.EventEmitter<ViewSettings>();
	readonly onChange = this.changed.event;

	constructor(private readonly state: vscode.Memento) {}

	get(): ViewSettings {
		return { ...defaultViewSettings, ...this.state.get<Partial<ViewSettings>>(key) };
	}

	async update(values: Partial<ViewSettings>): Promise<void> {
		await this.state.update(key, { ...this.get(), ...values });
		this.changed.fire(this.get());
	}

	dispose(): void {
		this.changed.dispose();
	}
}
