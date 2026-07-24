import {
  ACTIVE_JOB_KEY,
  CAPTURE_INTERVAL_MS,
  LAST_RESULT_KEY,
  MAX_CAPTURE_DURATION_MS,
  MAX_DOCUMENT_GROWTH,
  MAX_OUTPUT_HEIGHT,
  MAX_OUTPUT_PIXELS,
  MAX_SLICES,
  PREVIEW_DURATION_MS
} from "./shared/constants";
import {captureFilename} from "./shared/filename";
import {exportPlan, pendingDownloads} from "./shared/export-policy";
import {getSettings} from "./shared/settings";
import {clearBlobs, deleteBlob, getBlob, putBlob} from "./shared/storage";
import type {
  BackgroundMessage,
  CaptureJob,
  CaptureMode,
  CaptureSlice,
  CompletionResult,
  ContentMessage,
  OffscreenMessage,
  OperationResult
} from "./shared/types";

let creatingOffscreen: Promise<void> | null = null;
let lastCaptureAt = 0;
const previewTimers = new Map<string, number>();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "UNKNOWN_ERROR";
}

async function getActiveJob(): Promise<CaptureJob | null> {
  const stored = await chrome.storage.session.get(ACTIVE_JOB_KEY);
  return (stored[ACTIVE_JOB_KEY] as CaptureJob | undefined) ?? null;
}

async function saveJob(job: CaptureJob): Promise<void> {
  await chrome.storage.session.set({[ACTIVE_JOB_KEY]: job});
}

async function clearJob(): Promise<void> {
  await chrome.storage.session.remove(ACTIVE_JOB_KEY);
}

async function ensureOffscreen(): Promise<void> {
  const url = chrome.runtime.getURL("offscreen.html");
  const existing = await chrome.runtime.getContexts({contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [url]});
  if (existing.length) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({url: "offscreen.html", reasons: ["BLOBS", "CLIPBOARD"], justification: "Crop, stitch, export, and copy local screenshots."}).finally(() => { creatingOffscreen = null; });
  }
  await creatingOffscreen;
}

async function callOffscreen<T>(message: OffscreenMessage): Promise<T> {
  await ensureOffscreen();
  const response = await chrome.runtime.sendMessage(message) as T & {error?: string};
  if (response?.error) throw new Error(response.error);
  return response;
}

async function injectContent(tabId: number): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, {target: "content", type: "PING"});
  } catch {
    await chrome.scripting.executeScript({target: {tabId}, files: ["content.js"]});
  }
}

async function sendContent<T>(tabId: number, message: ContentMessage): Promise<T> {
  return chrome.tabs.sendMessage(tabId, message) as Promise<T>;
}

async function captureVisible(windowId: number): Promise<{blob: Blob; width: number; height: number}> {
  const waitMs = Math.max(0, CAPTURE_INTERVAL_MS - (Date.now() - lastCaptureAt));
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, {format: "png"});
  lastCaptureAt = Date.now();
  const blob = await (await fetch(dataUrl)).blob();
  const image = await createImageBitmap(blob);
  const dimensions = {width: image.width, height: image.height};
  image.close();
  return {blob, ...dimensions};
}

async function newJob(mode: CaptureMode, suppliedTab?: chrome.tabs.Tab): Promise<CaptureJob> {
  const current = await getActiveJob();
  if (current && !["COMPLETED", "CANCELLED", "FAILED"].includes(current.status)) throw new Error("CAPTURE_BUSY");
  if (current) await clearBlobs();
  const tab = suppliedTab ?? (await chrome.tabs.query({active: true, lastFocusedWindow: true}))[0];
  if (tab?.id === undefined || tab.windowId === undefined) throw new Error("ACTIVE_TAB_NOT_FOUND");
  const job: CaptureJob = {id: crypto.randomUUID(), mode, status: mode === "region" ? "SELECTING" : "CAPTURING", tabId: tab.id, windowId: tab.windowId, createdAt: Date.now(), sourceUrl: tab.url, pageTitle: tab.title};
  await saveJob(job);
  return job;
}

async function storeCapture(job: CaptureJob, key: string) {
  const capture = await captureVisible(job.windowId);
  await putBlob(key, capture.blob);
  return capture;
}

async function routeAfterCapture(job: CaptureJob): Promise<void> {
  const settings = await getSettings();
  if (settings.afterCapture === "edit") {
    await openEditor(job);
    return;
  }
  const thumbnail = await callOffscreen<{thumbnail: string; width: number; height: number}>({target: "offscreen", type: "CREATE_THUMBNAIL", key: job.originalKey!});
  job.status = "PREVIEWING";
  job.previewExpiresAt = Date.now() + PREVIEW_DURATION_MS;
  await saveJob(job);
  try {
    await injectContent(job.tabId);
    await sendContent(job.tabId, {target: "content", type: "SHOW_PREVIEW", jobId: job.id, thumbnail: thumbnail.thumbnail, mode: job.mode, width: job.width ?? thumbnail.width, height: job.height ?? thumbnail.height});
    schedulePreviewFallback(job.id, PREVIEW_DURATION_MS + 250);
  } catch {
    await finalizeJob(job);
  }
}

function schedulePreviewFallback(jobId: string, delay: number) {
  const oldTimer = previewTimers.get(jobId);
  if (oldTimer) clearTimeout(oldTimer);
  previewTimers.set(jobId, setTimeout(() => void finishPreview(jobId), Math.max(0, delay)) as unknown as number);
}

function clearPreviewTimer(jobId: string) {
  const timer = previewTimers.get(jobId);
  if (timer) clearTimeout(timer);
  previewTimers.delete(jobId);
}

async function openEditor(job: CaptureJob): Promise<void> {
  clearPreviewTimer(job.id);
  job.status = "EDITING";
  delete job.previewExpiresAt;
  await saveJob(job);
  await chrome.tabs.create({url: chrome.runtime.getURL(`editor.html?job=${encodeURIComponent(job.id)}`)});
}

async function finishPreview(jobId: string): Promise<void> {
  const job = await getActiveJob();
  if (!job || job.id !== jobId || job.status !== "PREVIEWING") return;
  clearPreviewTimer(jobId);
  await finalizeJob(job);
}

async function startVisible(job: CaptureJob): Promise<void> {
  const key = `${job.id}:original`;
  const capture = await storeCapture(job, key);
  Object.assign(job, {originalKey: key, width: capture.width, height: capture.height});
  await saveJob(job);
  await routeAfterCapture(job);
}

async function startRegion(job: CaptureJob): Promise<void> {
  await injectContent(job.tabId);
  await sendContent(job.tabId, {target: "content", type: "START_REGION", jobId: job.id});
}

async function completeRegion(message: Extract<BackgroundMessage, {type: "REGION_CONFIRMED"}>): Promise<void> {
  const job = await getActiveJob();
  if (!job || job.id !== message.jobId || job.status !== "SELECTING") throw new Error("JOB_NOT_ACTIVE");
  const sourceKey = `${job.id}:viewport`;
  try {
    job.status = "CAPTURING";
    await saveJob(job);
    await storeCapture(job, sourceKey);
    const outputKey = `${job.id}:original`;
    const output = await callOffscreen<{width: number; height: number}>({target: "offscreen", type: "CROP_IMAGE", sourceKey, outputKey, rect: message.rect});
    Object.assign(job, {originalKey: outputKey, width: output.width, height: output.height});
    await saveJob(job);
    await routeAfterCapture(job);
  } catch (error) {
    await failJob(job, error);
    throw error;
  } finally {
    await deleteBlob(sourceKey).catch(() => undefined);
  }
}

async function assertJobActive(jobId: string): Promise<void> {
  const active = await getActiveJob();
  if (!active || active.id !== jobId || active.status === "CANCELLED") throw new Error("CAPTURE_CANCELLED");
}

async function startFullpage(job: CaptureJob): Promise<void> {
  await injectContent(job.tabId);
  const prepared = await sendContent<{documentHeight: number; viewportWidth: number; viewportHeight: number; error?: string}>(job.tabId, {target: "content", type: "PREPARE_FULLPAGE", jobId: job.id});
  if (prepared.error) throw new Error(prepared.error);
  const initialHeight = prepared.documentHeight;
  let documentHeight = initialHeight;
  let previousHeight = initialHeight;
  let growthCount = 0;
  let targetY = 0;
  const startedAt = Date.now();
  const slices: CaptureSlice[] = [];

  try {
    while (true) {
      await assertJobActive(job.id);
      if (slices.length >= MAX_SLICES) throw new Error("MAX_SLICES_EXCEEDED");
      if (Date.now() - startedAt >= MAX_CAPTURE_DURATION_MS) throw new Error("CAPTURE_TIMEOUT");
      const position = await sendContent<{actualY: number; documentHeight: number; viewportWidth: number; viewportHeight: number; error?: string}>(job.tabId, {target: "content", type: "SCROLL_FULLPAGE", jobId: job.id, y: targetY, capturedSlices: slices.length});
      if (position.error) throw new Error(position.error);
      documentHeight = position.documentHeight;
      if (documentHeight > previousHeight) growthCount += 1; else growthCount = 0;
      if (documentHeight > initialHeight * MAX_DOCUMENT_GROWTH || growthCount >= 3) throw new Error("INFINITE_PAGE_DETECTED");
      previousHeight = documentHeight;

      const key = `${job.id}:slice:${slices.length}`;
      const capture = await storeCapture(job, key);
      const scaleY = capture.height / position.viewportHeight;
      const outputHeight = Math.round(documentHeight * scaleY);
      if (outputHeight > MAX_OUTPUT_HEIGHT || capture.width * outputHeight > MAX_OUTPUT_PIXELS) {
        await deleteBlob(key);
        throw new Error("IMAGE_TOO_LARGE");
      }
      slices.push({key, actualY: position.actualY, viewportWidth: position.viewportWidth, viewportHeight: position.viewportHeight, imageWidth: capture.width, imageHeight: capture.height});
      if (position.actualY + position.viewportHeight >= documentHeight - 1) break;
      const nextY = Math.min(position.actualY + position.viewportHeight, documentHeight - position.viewportHeight);
      if (nextY <= position.actualY) throw new Error("SCROLL_STALLED");
      targetY = nextY;
    }
  } catch (error) {
    await Promise.allSettled(slices.map((slice) => deleteBlob(slice.key)));
    throw error;
  } finally {
    try { await sendContent(job.tabId, {target: "content", type: "RESTORE_FULLPAGE", jobId: job.id}); } catch { /* page may have navigated */ }
  }

  job.status = "PROCESSING";
  await assertJobActive(job.id);
  await saveJob(job);
  const outputKey = `${job.id}:original`;
  try {
    const output = await callOffscreen<{width: number; height: number}>({target: "offscreen", type: "STITCH_IMAGES", outputKey, slices, documentHeight});
    Object.assign(job, {originalKey: outputKey, width: output.width, height: output.height});
  } catch (error) {
    await Promise.allSettled(slices.map((slice) => deleteBlob(slice.key)));
    throw error;
  }
  await saveJob(job);
  await routeAfterCapture(job);
}

async function runCapture(job: CaptureJob): Promise<void> {
  try {
    if (job.mode === "region") await startRegion(job);
    else if (job.mode === "fullpage") await startFullpage(job);
    else await startVisible(job);
  } catch (error) {
    const active = await getActiveJob();
    if (active?.id === job.id) await failJob(job, error);
  }
}

async function startCapture(mode: CaptureMode, tab?: chrome.tabs.Tab): Promise<{jobId: string}> {
  const job = await newJob(mode, tab);
  void runCapture(job);
  return {jobId: job.id};
}

async function waitForDownload(downloadId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error("DOWNLOAD_TIMEOUT")), 60_000);
    const listener = (delta: chrome.downloads.DownloadDelta) => {
      if (delta.id !== downloadId || !delta.state?.current) return;
      if (delta.state.current === "complete") finish();
      else if (delta.state.current === "interrupted") finish(new Error(delta.error?.current ?? "DOWNLOAD_INTERRUPTED"));
    };
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      chrome.downloads.onChanged.removeListener(listener);
      if (error) reject(error); else resolve();
    };
    chrome.downloads.onChanged.addListener(listener);
  });
}

async function downloadBlob(key: string, filename: string): Promise<void> {
  const {url} = await callOffscreen<{url: string}>({target: "offscreen", type: "CREATE_OBJECT_URL", key});
  try {
    const downloadId = await chrome.downloads.download({url, filename, conflictAction: "uniquify", saveAs: false});
    await waitForDownload(downloadId);
  } finally {
    await callOffscreen({target: "offscreen", type: "REVOKE_OBJECT_URL", url});
  }
}

async function runOperation(operation: () => Promise<void>, fallbackCode: string): Promise<OperationResult> {
  try {
    await operation();
    return {state: "success"};
  } catch (error) {
    return {state: "failed", errorCode: errorMessage(error) || fallbackCode};
  }
}

async function finalizeJob(job: CaptureJob, options?: {edited?: boolean; containsRedaction?: boolean; keepOriginal?: boolean}): Promise<CompletionResult> {
  if (!job.originalKey) throw new Error("ORIGINAL_NOT_FOUND");
  job.status = "EXPORTING";
  await saveJob(job);
  const settings = await getSettings();
  const plan = exportPlan({originalKey: job.originalKey, annotatedKey: job.annotatedKey, edited: options?.edited === true, containsRedaction: options?.containsRedaction === true, requestedKeepOriginal: options?.keepOriginal, defaultKeepOriginal: settings.saveOriginalWhenEdited});
  const finalKey = plan.finalKey;
  const savedKeys = new Set(job.savedKeys ?? []);
  const pending = pendingDownloads(plan.downloads, savedKeys);
  const savePromise = runOperation(async () => {
    for (const item of pending) {
      await downloadBlob(item.key, captureFilename(job.sourceUrl, job.mode, item.suffix));
      savedKeys.add(item.key);
      job.savedKeys = [...savedKeys];
      await saveJob(job);
    }
  }, "SAVE_FAILED");
  const copyPromise: Promise<OperationResult> = settings.autoCopy
    ? job.copiedKey === finalKey
      ? Promise.resolve({state: "success"})
      : runOperation(async () => {
          await callOffscreen({target: "offscreen", type: "COPY_IMAGE", key: finalKey});
          job.copiedKey = finalKey;
          await saveJob(job);
        }, "CLIPBOARD_FAILED")
    : Promise.resolve({state: "skipped"});
  const [save, copy] = await Promise.all([savePromise, copyPromise]);
  const result: CompletionResult = {jobId: job.id, save, copy, completedAt: Date.now(), retryable: save.state === "failed" || copy.state === "failed"};
  await chrome.storage.session.set({[LAST_RESULT_KEY]: result});
  const succeeded = save.state !== "failed" && copy.state !== "failed";
  job.status = succeeded ? "COMPLETED" : "FAILED";
  await saveJob(job);
  await chrome.action.setBadgeBackgroundColor({color: succeeded ? "#1f9d61" : "#c53a3a"});
  await chrome.action.setBadgeText({text: succeeded ? "✓" : "!"});
  try {
    await injectContent(job.tabId);
    await sendContent(job.tabId, {target: "content", type: "SHOW_RESULT", result});
  } catch { /* restricted page */ }
  if (succeeded) {
    await Promise.allSettled([...new Set([job.originalKey, job.annotatedKey].filter(Boolean) as string[])].map(deleteBlob));
    await clearJob();
  }
  return result;
}

async function failJob(job: CaptureJob, error: unknown, options?: {retainForRetry?: boolean}): Promise<void> {
  const code = errorMessage(error);
  job.status = "FAILED";
  job.errorCode = code;
  if (!options?.retainForRetry) {
    await clearBlobs();
    delete job.originalKey;
    delete job.annotatedKey;
  }
  await saveJob(job);
  const settings = await getSettings();
  const copy: OperationResult = settings.autoCopy ? job.copiedKey ? {state: "success"} : {state: "failed", errorCode: code} : {state: "skipped"};
  const result: CompletionResult = {jobId: job.id, save: {state: "failed", errorCode: code}, copy, completedAt: Date.now(), retryable: options?.retainForRetry === true};
  await chrome.storage.session.set({[LAST_RESULT_KEY]: result});
  await chrome.action.setBadgeBackgroundColor({color: "#c53a3a"});
  await chrome.action.setBadgeText({text: "!"});
  try {
    await injectContent(job.tabId);
    await sendContent(job.tabId, {target: "content", type: "SHOW_RESULT", result});
  } catch { /* restricted page */ }
}

async function cancelJob(jobId: string): Promise<void> {
  const job = await getActiveJob();
  if (!job || job.id !== jobId) return;
  clearPreviewTimer(jobId);
  if (job.mode === "fullpage") {
    try { await sendContent(job.tabId, {target: "content", type: "RESTORE_FULLPAGE", jobId}); } catch { /* page may have navigated */ }
  }
  job.status = "CANCELLED";
  await clearBlobs();
  await clearJob();
}

async function handleMessage(message: BackgroundMessage) {
  switch (message.type) {
    case "START_CAPTURE": return startCapture(message.mode);
    case "REGION_CONFIRMED": await completeRegion(message); return {ok: true};
    case "CANCEL_JOB": await cancelJob(message.jobId); return {ok: true};
    case "PREVIEW_EDIT": {
      const job = await getActiveJob();
      if (!job || job.id !== message.jobId) throw new Error("JOB_NOT_ACTIVE");
      await openEditor(job);
      return {ok: true};
    }
    case "PREVIEW_TIMEOUT": await finishPreview(message.jobId); return {ok: true};
    case "EDITOR_COMPLETE": {
      const job = await getActiveJob();
      if (!job || job.id !== message.jobId) throw new Error("JOB_NOT_ACTIVE");
      if (message.annotatedKey) job.annotatedKey = message.annotatedKey;
      job.containsRedaction = message.containsRedaction;
      job.keepOriginal = message.keepOriginal;
      return finalizeJob(job, message);
    }
    case "RETRY_OUTPUT": {
      const job = await getActiveJob();
      if (!job || job.id !== message.jobId) throw new Error("JOB_NOT_ACTIVE");
      return finalizeJob(job, {edited: Boolean(job.annotatedKey), containsRedaction: job.containsRedaction, keepOriginal: job.keepOriginal});
    }
  }
}

chrome.runtime.onMessage.addListener((message: BackgroundMessage, _sender, sendResponse) => {
  if (message?.target !== "background") return false;
  void handleMessage(message).then(sendResponse).catch((error: unknown) => sendResponse({error: errorMessage(error)}));
  return true;
});

chrome.commands.onCommand.addListener((command, tab) => {
  const modes: Record<string, CaptureMode> = {"capture-region": "region", "capture-visible": "visible", "capture-fullpage": "fullpage"};
  const mode = modes[command];
  if (mode) void startCapture(mode, tab).catch(() => undefined);
});

chrome.runtime.onInstalled.addListener(() => {
  void Promise.all([clearBlobs(), chrome.storage.session.clear(), chrome.action.setBadgeText({text: ""})]);
});

chrome.runtime.onStartup.addListener(() => {
  void Promise.all([clearBlobs(), chrome.storage.session.clear(), chrome.action.setBadgeText({text: ""})]);
});

void getActiveJob().then((job) => {
  if (!job) return;
  if (job.status === "PREVIEWING" && job.previewExpiresAt) schedulePreviewFallback(job.id, job.previewExpiresAt - Date.now());
  else if (["CAPTURING", "PROCESSING"].includes(job.status)) void failJob(job, new Error("WORKER_INTERRUPTED"));
  else if (job.status === "EXPORTING") void failJob(job, new Error("WORKER_INTERRUPTED"), {retainForRetry: true});
});
