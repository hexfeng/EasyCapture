import {DEFAULT_SETTINGS, SETTINGS_KEY} from "./constants";
import type {UserSettings} from "./types";

export async function getSettings(): Promise<UserSettings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return {...DEFAULT_SETTINGS, ...(stored[SETTINGS_KEY] as Partial<UserSettings> | undefined)};
}

export async function saveSettings(settings: UserSettings): Promise<void> {
  await chrome.storage.local.set({[SETTINGS_KEY]: settings});
}
