import {expect, test, chromium, type BrowserContext, type Page} from "@playwright/test";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {createServer, type Server} from "node:http";

let context: BrowserContext;
let extensionId = "";
let profileDir = "";
let server: Server;
let testPageUrl = "";

async function extensionPage(path: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/${path}`);
  return page;
}

test.beforeAll(async () => {
  server = createServer((_request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end('<!doctype html><html><head><title>EasyCapture test page</title><style>body{margin:0;font:24px system-ui;background:#eef3ff}.hero{height:100vh;display:grid;place-items:center;color:#17223b}</style></head><body><main class="hero"><h1>Deterministic capture page</h1></main></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("TEST_SERVER_FAILED");
  testPageUrl = `http://127.0.0.1:${address.port}`;
  profileDir = await mkdtemp(join(tmpdir(), "easycapture-e2e-"));
  const extensionPath = resolve("dist");
  context = await chromium.launchPersistentContext(profileDir, {
    channel: "chromium",
    headless: true,
    viewport: {width: 1536, height: 1024},
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  });
  let worker = context.serviceWorkers()[0];
  if (!worker) worker = await context.waitForEvent("serviceworker");
  extensionId = new URL(worker.url()).host;
});

test.afterAll(async () => {
  await context?.close();
  await new Promise<void>((resolve, reject) => server?.close((error) => error ? reject(error) : resolve()));
  if (profileDir) await rm(profileDir, {recursive: true, force: true});
});

test("popup exposes the three capture modes and settings", async () => {
  const page = await extensionPage("popup.html");
  await expect(page.locator(".brand")).toContainText("EasyCapture");
  await expect(page.getByRole("button", {name: "Capture region Alt+Shift+1"})).toBeVisible();
  await expect(page.getByRole("button", {name: "Capture visible area Alt+Shift+2"})).toBeVisible();
  await expect(page.getByRole("button", {name: "Capture full page Beta Alt+Shift+3"})).toBeVisible();
  await expect(page.getByRole("button", {name: "Settings"})).toBeVisible();
  const screenshotDir = process.env.EASYCAPTURE_SCREENSHOT_DIR;
  if (screenshotDir) await page.locator(".popup-shell").screenshot({path: join(screenshotDir, "easycapture-popup.png")});
  await page.close();
});

test("capture permission failures are reported without an unsafe retry", async () => {
  const control = await extensionPage("settings.html");
  await control.evaluate(async () => {
    await chrome.storage.local.set({settings: {afterCapture: "preview", autoCopy: false, saveOriginalWhenEdited: true, theme: "system"}});
    await chrome.storage.session.clear();
  });
  const page = await context.newPage();
  await page.goto(testPageUrl);
  await page.bringToFront();
  const started = await control.evaluate(async () => chrome.runtime.sendMessage({target: "background", type: "START_CAPTURE", mode: "visible"}) as Promise<{error?: string}>);
  expect(started.error).toBeUndefined();
  await expect.poll(() => control.evaluate(async () => ((await chrome.storage.session.get("activeJob")).activeJob as {status?: string} | undefined)?.status)).not.toBeUndefined();
  const active = await control.evaluate(async () => (await chrome.storage.session.get("activeJob")).activeJob as {status: string; errorCode?: string});
  expect(active.status).toBe("FAILED");
  expect(active.errorCode).toContain("activeTab");
  const result = await control.evaluate(async () => (await chrome.storage.session.get("lastResult")).lastResult as {save: {state: string}; copy: {state: string}; retryable: boolean});
  expect(result).toMatchObject({save: {state: "failed"}, copy: {state: "skipped"}, retryable: false});
  const popup = await extensionPage("popup.html");
  await expect(popup.locator("footer")).toContainText("Last capture: Capture failed");
  await expect(popup.getByRole("button", {name: "Retry"})).toHaveCount(0);
  await Promise.all([page.close(), popup.close(), control.close()]);
});

test("settings persist and editor supports a real annotation", async () => {
  const settings = await extensionPage("settings.html");
  await settings.evaluate(async () => chrome.storage.local.set({settings: {afterCapture: "preview", autoCopy: true, saveOriginalWhenEdited: true, theme: "system"}}));
  await settings.reload();
  const afterCapture = settings.locator("select");
  await expect(afterCapture).toHaveValue("preview");
  await afterCapture.selectOption("edit");
  await settings.reload();
  await expect(afterCapture).toHaveValue("edit");

  const autoCopy = settings.getByRole("switch", {name: "Copy final image automatically"});
  await expect(autoCopy).toHaveAttribute("aria-checked", "true");
  await autoCopy.click();
  await expect(autoCopy).toHaveAttribute("aria-checked", "false");
  await autoCopy.click();
  await expect(autoCopy).toHaveAttribute("aria-checked", "true");

  const jobId = "e2e-editor-job";
  await settings.evaluate(async ({jobId}) => {
    const source = document.createElement("canvas");
    source.width = 2560;
    source.height = 1440;
    const painter = source.getContext("2d")!;
    const gradient = painter.createLinearGradient(0, 0, 2560, 1440);
    gradient.addColorStop(0, "#edf3ff");
    gradient.addColorStop(1, "#cad9f7");
    painter.fillStyle = gradient;
    painter.fillRect(0, 0, 2560, 1440);
    painter.fillStyle = "#17223b";
    painter.font = "600 46px system-ui";
    painter.fillText("EasyCapture editing canvas", 72, 110);
    painter.fillStyle = "#ffffff";
    painter.fillRect(72, 160, 2416, 1190);
    painter.fillStyle = "#42526e";
    painter.font = "28px system-ui";
    painter.fillText("Draw, redact, crop, and export locally.", 112, 230);
    const blob = await new Promise<Blob>((resolve, reject) => source.toBlob((value) => value ? resolve(value) : reject(new Error("PNG_FAILED")), "image/png"));
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("easycapture", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("blobs");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("blobs", "readwrite");
      transaction.objectStore("blobs").put(blob, `${jobId}:original`);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
    await chrome.storage.session.set({activeJob: {id: jobId, mode: "visible", status: "EDITING", tabId: 0, windowId: 0, createdAt: Date.now(), sourceUrl: "https://example.com/report", originalKey: `${jobId}:original`, width: 2560, height: 1440}});
  }, {jobId});

  const editor = await extensionPage(`editor.html?job=${jobId}`);
  const canvas = editor.locator(".upper-canvas");
  await expect(canvas).toBeVisible();
  const rectangle = editor.getByRole("button", {name: "Rectangle"});
  await rectangle.click();
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  await editor.mouse.move(bounds!.x + 220, bounds!.y + 180);
  await editor.mouse.down();
  await editor.mouse.move(bounds!.x + 600, bounds!.y + 380);
  await editor.mouse.up();
  await expect(editor.getByText("Keep original after editing", {exact: true})).toBeVisible();
  await expect(editor.getByRole("button", {name: "Undo"})).toBeEnabled();
  await editor.getByRole("button", {name: "Undo"}).click();
  await expect(editor.getByRole("button", {name: "Undo"})).toBeDisabled();
  await editor.getByRole("button", {name: "Redo"}).click();
  await expect(editor.getByRole("button", {name: "Undo"})).toBeEnabled();
  await editor.getByRole("button", {name: "Arrow"}).click();
  await editor.mouse.move(bounds!.x + 320, bounds!.y + 440);
  await editor.mouse.down();
  await editor.mouse.move(bounds!.x + 720, bounds!.y + 260);
  await editor.mouse.up();
  await editor.getByRole("button", {name: "Redact"}).click();
  await editor.mouse.move(bounds!.x + 680, bounds!.y + 430);
  await editor.mouse.down();
  await editor.mouse.move(bounds!.x + 980, bounds!.y + 500);
  await editor.mouse.up();
  const keepUnredacted = editor.getByText("Keep unredacted original", {exact: true});
  await expect(keepUnredacted).toBeVisible();
  await expect(editor.locator(".keep-original input")).not.toBeChecked();
  const screenshotDir = process.env.EASYCAPTURE_SCREENSHOT_DIR;
  if (screenshotDir) await editor.screenshot({path: join(screenshotDir, "easycapture-editor.png")});
  await editor.getByRole("button", {name: "Finish"}).click();
  await expect.poll(() => settings.evaluate(async () => ((await chrome.storage.session.get("lastResult")).lastResult as {save?: {state?: string}} | undefined)?.save?.state)).toBe("success");
  const result = await settings.evaluate(async () => (await chrome.storage.session.get("lastResult")).lastResult as {save: {state: string}; copy: {state: string}});
  expect(result.save.state).toBe("success");
  expect(result.copy.state, JSON.stringify(result.copy)).toBe("success");
  const downloads = await settings.evaluate(async () => chrome.downloads.search({orderBy: ["-startTime"]}));
  expect(downloads).toHaveLength(1);
  expect(downloads[0]?.state).toBe("complete");
  expect(downloads[0]?.exists).toBe(true);
  expect(downloads[0]?.mime).toBe("image/png");
  await settings.close();
});
