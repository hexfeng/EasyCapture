export type CaptureMode = "region" | "visible" | "fullpage";

export type CaptureStatus =
  | "SELECTING"
  | "CAPTURING"
  | "PREVIEWING"
  | "PROCESSING"
  | "EDITING"
  | "EXPORTING"
  | "COMPLETED"
  | "CANCELLED"
  | "FAILED";

export interface SelectionRect {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  visualOffsetX: number;
  visualOffsetY: number;
}

export interface CaptureSlice {
  key: string;
  actualY: number;
  viewportWidth: number;
  viewportHeight: number;
  imageWidth: number;
  imageHeight: number;
}

export interface CaptureJob {
  id: string;
  mode: CaptureMode;
  status: CaptureStatus;
  tabId: number;
  windowId: number;
  createdAt: number;
  sourceUrl?: string;
  pageTitle?: string;
  originalKey?: string;
  annotatedKey?: string;
  width?: number;
  height?: number;
  errorCode?: string;
  previewExpiresAt?: number;
  savedKeys?: string[];
  copiedKey?: string;
  containsRedaction?: boolean;
  keepOriginal?: boolean;
}

export interface UserSettings {
  afterCapture: "preview" | "edit";
  autoCopy: boolean;
  saveOriginalWhenEdited: boolean;
  theme: "system";
}

export type OperationState = "success" | "failed" | "skipped";

export interface OperationResult {
  state: OperationState;
  errorCode?: string;
}

export interface CompletionResult {
  jobId: string;
  save: OperationResult;
  copy: OperationResult;
  completedAt: number;
  retryable?: boolean;
}

export interface EditorSnapshot {
  objects: unknown[];
  crop: {x: number; y: number; width: number; height: number} | null;
}

export type BackgroundMessage =
  | {target: "background"; type: "START_CAPTURE"; mode: CaptureMode}
  | {target: "background"; type: "REGION_CONFIRMED"; jobId: string; rect: SelectionRect}
  | {target: "background"; type: "CANCEL_JOB"; jobId: string}
  | {target: "background"; type: "PREVIEW_EDIT"; jobId: string}
  | {target: "background"; type: "PREVIEW_TIMEOUT"; jobId: string}
  | {target: "background"; type: "EDITOR_COMPLETE"; jobId: string; annotatedKey?: string; edited: boolean; containsRedaction: boolean; keepOriginal: boolean}
  | {target: "background"; type: "RETRY_OUTPUT"; jobId: string};

export type ContentMessage =
  | {target: "content"; type: "PING"}
  | {target: "content"; type: "START_REGION"; jobId: string}
  | {target: "content"; type: "SHOW_PREVIEW"; jobId: string; thumbnail: string; mode: CaptureMode; width: number; height: number}
  | {target: "content"; type: "SHOW_RESULT"; result: CompletionResult}
  | {target: "content"; type: "PREPARE_FULLPAGE"; jobId: string}
  | {target: "content"; type: "SCROLL_FULLPAGE"; jobId: string; y: number; capturedSlices: number}
  | {target: "content"; type: "RESTORE_FULLPAGE"; jobId: string};

export type OffscreenMessage =
  | {target: "offscreen"; type: "CROP_IMAGE"; sourceKey: string; outputKey: string; rect: SelectionRect}
  | {target: "offscreen"; type: "STITCH_IMAGES"; outputKey: string; slices: CaptureSlice[]; documentHeight: number}
  | {target: "offscreen"; type: "CREATE_THUMBNAIL"; key: string}
  | {target: "offscreen"; type: "CREATE_OBJECT_URL"; key: string}
  | {target: "offscreen"; type: "REVOKE_OBJECT_URL"; url: string}
  | {target: "offscreen"; type: "COPY_IMAGE"; key: string};

export type ExtensionMessage = BackgroundMessage | ContentMessage | OffscreenMessage;
