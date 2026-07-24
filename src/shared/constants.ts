import type {UserSettings} from "./types";

export const DEFAULT_SETTINGS: UserSettings = {
  afterCapture: "preview",
  autoCopy: true,
  saveOriginalWhenEdited: true,
  theme: "system"
};

export const PREVIEW_DURATION_MS = 3_000;
export const CAPTURE_INTERVAL_MS = 550;
export const LAYOUT_TIMEOUT_MS = 1_500;
export const WATCHDOG_TIMEOUT_MS = 5_000;
export const MAX_SLICES = 40;
export const MAX_CAPTURE_DURATION_MS = 90_000;
export const MAX_OUTPUT_HEIGHT = 32_000;
export const MAX_OUTPUT_PIXELS = 64_000_000;
export const MAX_DOCUMENT_GROWTH = 1.2;
export const HISTORY_LIMIT = 50;

export const ACTIVE_JOB_KEY = "activeJob";
export const LAST_RESULT_KEY = "lastResult";
export const SETTINGS_KEY = "settings";
