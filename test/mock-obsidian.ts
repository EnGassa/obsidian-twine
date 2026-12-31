import { vi } from "vitest";

export class Plugin {
	loadData = vi.fn();
	saveData = vi.fn();
	addSettingTab = vi.fn();
	addStatusBarItem = vi.fn(() => ({ setText: vi.fn() }));
	addRibbonIcon = vi.fn();
	addCommand = vi.fn();
	registerEvent = vi.fn();
	registerInterval = vi.fn();
	register = vi.fn();
}

export class Notice {}

export const Platform = {
	isMobile: false,
};

export class PluginSettingTab {
	constructor(public app: unknown, public plugin: unknown) {}
	display() {}
}

export class Setting {
	constructor(public containerEl: unknown) {}
	setName = vi.fn().mockReturnThis();
	setDesc = vi.fn().mockReturnThis();
	setHeading = vi.fn().mockReturnThis();
	addText(callback: (text: object) => void) {
		const inputEl = Object.assign(new EventTarget(), { value: "" });
		callback({
			inputEl,
			setPlaceholder: vi.fn().mockReturnThis(),
			setValue(value: string) {
				inputEl.value = value;
				return this;
			},
			onChange(listener: (value: string) => void) {
				inputEl.addEventListener("input", () => listener(inputEl.value));
			},
		});
		return this;
	}
	addToggle = vi.fn().mockReturnThis();
	addButton = vi.fn().mockReturnThis();
}

export class App {}
export class Vault {}
export class TFile {}

export const requestUrl = vi.fn();

export interface PluginManifest {
	id: string;
	name: string;
	version: string;
	minAppVersion: string;
	description: string;
	author: string;
	authorUrl?: string;
	isDesktopOnly?: boolean;
}

