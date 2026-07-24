(() => {
  const scopedWindow = window as Window & {__easyCaptureInstalled?: boolean};
  if (scopedWindow.__easyCaptureInstalled) return;
  scopedWindow.__easyCaptureInstalled = true;

  type Rect = {x: number; y: number; width: number; height: number};
  type HiddenStyle = {element: HTMLElement; visibility: string; priority: string};
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const frames = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const isInput = (element: Element | null) => element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || (element instanceof HTMLElement && element.isContentEditable);
  const l = (key: string, fallback: string) => chrome.i18n.getMessage(key) || fallback;

  let activeHost: HTMLElement | null = null;
  let fullpage: {
    jobId: string;
    scrollX: number;
    scrollY: number;
    scrollBehavior: string;
    scrollSnapType: string;
    pauseStyle: HTMLStyleElement;
    hidden: HiddenStyle[];
    previousRects: Map<Element, DOMRect>;
    progressHost: HTMLElement;
    watchdog?: number;
  } | null = null;

  function removeActiveHost() {
    activeHost?.remove();
    activeHost = null;
  }

  function createHost(): {host: HTMLElement; root: ShadowRoot} {
    removeActiveHost();
    const host = document.createElement("div");
    host.dataset.easyCapture = "true";
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none";
    const root = host.attachShadow({mode: "closed"});
    (document.documentElement || document.body).append(host);
    activeHost = host;
    return {host, root};
  }

  function baseStyles() {
    return `
      :host{color-scheme:light dark;font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
      *{box-sizing:border-box}
      button{font:inherit}
      @media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
    `;
  }

  function startRegion(jobId: string) {
    const {host, root} = createHost();
    host.style.pointerEvents = "auto";
    root.innerHTML = `<style>${baseStyles()}
      .overlay{position:fixed;inset:0;cursor:crosshair;background:rgba(12,18,28,.58);user-select:none}
      .selection{position:absolute;border:2px solid #2f6fed;background:rgba(47,111,237,.08);box-shadow:0 0 0 99999px rgba(12,18,28,.1);cursor:move}
      .selection[hidden]{display:none}
      .size{position:absolute;top:-32px;left:50%;transform:translateX(-50%);padding:5px 9px;border-radius:6px;background:#2f6fed;color:#fff;font-size:12px;white-space:nowrap}
      .handle{position:absolute;width:10px;height:10px;border:2px solid #2f6fed;background:#fff;border-radius:2px}
      [data-handle=nw]{left:-6px;top:-6px;cursor:nwse-resize}[data-handle=n]{left:50%;top:-6px;transform:translateX(-50%);cursor:ns-resize}[data-handle=ne]{right:-6px;top:-6px;cursor:nesw-resize}
      [data-handle=e]{right:-6px;top:50%;transform:translateY(-50%);cursor:ew-resize}[data-handle=se]{right:-6px;bottom:-6px;cursor:nwse-resize}[data-handle=s]{left:50%;bottom:-6px;transform:translateX(-50%);cursor:ns-resize}
      [data-handle=sw]{left:-6px;bottom:-6px;cursor:nesw-resize}[data-handle=w]{left:-6px;top:50%;transform:translateY(-50%);cursor:ew-resize}
      .actions{position:absolute;right:0;bottom:-48px;display:flex;gap:8px}
      .actions button{border:1px solid rgba(255,255,255,.35);border-radius:8px;padding:8px 14px;cursor:pointer;background:#fff;color:#172033;box-shadow:0 4px 14px rgba(0,0,0,.22)}
      .actions .confirm{border-color:#2f6fed;background:#2f6fed;color:#fff}
    </style><div class="overlay"><div class="selection" hidden><div class="size"></div>${["nw","n","ne","e","se","s","sw","w"].map((handle) => `<span class="handle" data-handle="${handle}"></span>`).join("")}<div class="actions"><button class="cancel" type="button">${l("cancel", "Cancel")}</button><button class="confirm" type="button">${l("confirm", "Confirm")}</button></div></div></div>`;
    const overlay = root.querySelector<HTMLElement>(".overlay")!;
    const selection = root.querySelector<HTMLElement>(".selection")!;
    const size = root.querySelector<HTMLElement>(".size")!;
    let rect: Rect = {x: 0, y: 0, width: 0, height: 0};
    let operation: {kind: "create" | "move" | "resize"; startX: number; startY: number; initial: Rect; handle?: string} | null = null;

    const clampRect = (next: Rect): Rect => {
      const width = Math.max(2, Math.min(next.width, window.innerWidth));
      const height = Math.max(2, Math.min(next.height, window.innerHeight));
      return {x: Math.max(0, Math.min(next.x, window.innerWidth - width)), y: Math.max(0, Math.min(next.y, window.innerHeight - height)), width, height};
    };
    const render = () => {
      selection.hidden = rect.width < 2 || rect.height < 2;
      selection.style.left = `${rect.x}px`;
      selection.style.top = `${rect.y}px`;
      selection.style.width = `${rect.width}px`;
      selection.style.height = `${rect.height}px`;
      size.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
    };
    const finish = async () => {
      if (rect.width < 2 || rect.height < 2) return;
      removeActiveHost();
      await frames();
      const visual = window.visualViewport;
      await chrome.runtime.sendMessage({target: "background", type: "REGION_CONFIRMED", jobId, rect: {...rect, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, visualOffsetX: visual?.offsetLeft ?? 0, visualOffsetY: visual?.offsetTop ?? 0}});
    };
    const cancel = () => {
      removeActiveHost();
      void chrome.runtime.sendMessage({target: "background", type: "CANCEL_JOB", jobId});
    };

    overlay.addEventListener("pointerdown", (event) => {
      const target = event.composedPath()[0] as HTMLElement;
      if (target.closest("button")) return;
      const handle = target.dataset.handle;
      const kind = handle ? "resize" : target === selection || target.closest(".selection") ? "move" : "create";
      operation = {kind, startX: event.clientX, startY: event.clientY, initial: {...rect}, handle};
      if (kind === "create") rect = {x: event.clientX, y: event.clientY, width: 2, height: 2};
      overlay.setPointerCapture(event.pointerId);
      render();
    });
    overlay.addEventListener("pointermove", (event) => {
      if (!operation) return;
      const dx = event.clientX - operation.startX;
      const dy = event.clientY - operation.startY;
      if (operation.kind === "create") {
        rect = clampRect({x: Math.min(operation.startX, event.clientX), y: Math.min(operation.startY, event.clientY), width: Math.abs(dx), height: Math.abs(dy)});
      } else if (operation.kind === "move") {
        rect = clampRect({...operation.initial, x: operation.initial.x + dx, y: operation.initial.y + dy});
      } else {
        let {x, y, width, height} = operation.initial;
        const handle = operation.handle ?? "";
        if (handle.includes("e")) width += dx;
        if (handle.includes("s")) height += dy;
        if (handle.includes("w")) { x += dx; width -= dx; }
        if (handle.includes("n")) { y += dy; height -= dy; }
        if (width < 2) { x += width - 2; width = 2; }
        if (height < 2) { y += height - 2; height = 2; }
        rect = clampRect({x, y, width, height});
      }
      render();
    });
    overlay.addEventListener("pointerup", () => { operation = null; });
    root.querySelector(".confirm")?.addEventListener("click", () => void finish());
    root.querySelector(".cancel")?.addEventListener("click", cancel);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { document.removeEventListener("keydown", onKey, true); cancel(); }
      if (event.key === "Enter") { event.preventDefault(); document.removeEventListener("keydown", onKey, true); void finish(); }
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key) && rect.width >= 2) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        rect = clampRect({...rect, x: rect.x + (event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0), y: rect.y + (event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0)});
        render();
      }
    };
    document.addEventListener("keydown", onKey, true);
  }

  function showPreview(message: {jobId: string; thumbnail: string; mode: string; width: number; height: number}) {
    const {host, root} = createHost();
    host.style.cssText = "all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483647;pointer-events:auto";
    const modeLabel = message.mode === "region" ? l("captureRegion", "Capture region") : message.mode === "fullpage" ? `${l("captureFullpage", "Capture full page")} · Beta` : l("captureVisible", "Capture visible area");
    root.innerHTML = `<style>${baseStyles()}
      .card{width:300px;padding:14px;border:1px solid #d9dee8;border-radius:12px;background:#fff;color:#172033;box-shadow:0 16px 40px rgba(17,24,39,.22)}
      @media(prefers-color-scheme:dark){.card{border-color:#3b4556;background:#202733;color:#f7f8fa}}
      .top{display:flex;gap:12px;align-items:center}.thumb{width:104px;height:70px;object-fit:contain;border:1px solid #e1e5ec;border-radius:7px;background:#f6f7f9;cursor:pointer}
      .copy{min-width:0;flex:1}.title{font-size:15px;font-weight:700}.meta{margin-top:5px;color:#667085;font-size:12px}.edit{width:100%;margin-top:12px;border:0;border-radius:8px;padding:9px;background:#2f6fed;color:#fff;font-weight:650;cursor:pointer}
      .bar{height:3px;margin-top:12px;border-radius:3px;background:#e6eaf0;overflow:hidden}.progress{height:100%;background:#2f6fed;width:100%}.hint{margin-top:7px;color:#667085;font-size:11px;text-align:center}
    </style><div class="card" role="status" aria-live="polite"><div class="top"><img class="thumb" alt="${l("previewImageAlt", "Screenshot preview")}" src="${message.thumbnail}"><div class="copy"><div class="title">${l("previewReady", "Screenshot ready")}</div><div class="meta">${message.width} × ${message.height} · ${modeLabel}</div></div></div><button class="edit" type="button">${l("edit", "Edit")}</button><div class="bar"><div class="progress"></div></div><div class="hint">${l("previewHint", "Save and copy after 3 seconds")}</div></div>`;
    const card = root.querySelector<HTMLElement>(".card")!;
    const progress = root.querySelector<HTMLElement>(".progress")!;
    let remaining = 3_000;
    let started = performance.now();
    let timer: number | undefined;
    let animation: number | undefined;
    let done = false;
    const stop = () => { if (timer) clearTimeout(timer); if (animation) cancelAnimationFrame(animation); };
    const timeout = () => {
      if (done) return;
      done = true;
      stop();
      removeActiveHost();
      document.removeEventListener("keydown", onKey, true);
      void chrome.runtime.sendMessage({target: "background", type: "PREVIEW_TIMEOUT", jobId: message.jobId});
    };
    const tick = () => {
      const elapsed = performance.now() - started;
      progress.style.width = `${Math.max(0, (remaining - elapsed) / 3_000) * 100}%`;
      animation = requestAnimationFrame(tick);
    };
    const resume = () => {
      if (done || timer) return;
      started = performance.now();
      timer = window.setTimeout(timeout, remaining);
      animation = requestAnimationFrame(tick);
    };
    const pause = () => {
      if (!timer) return;
      remaining = Math.max(0, remaining - (performance.now() - started));
      stop();
      timer = undefined;
      animation = undefined;
      progress.style.width = `${remaining / 3_000 * 100}%`;
    };
    const edit = () => {
      if (done) return;
      done = true;
      stop();
      removeActiveHost();
      document.removeEventListener("keydown", onKey, true);
      void chrome.runtime.sendMessage({target: "background", type: "PREVIEW_EDIT", jobId: message.jobId});
    };
    const onKey = (event: KeyboardEvent) => { if ((event.key === "e" || event.key === "E") && !isInput(document.activeElement)) { event.preventDefault(); edit(); } };
    card.addEventListener("mouseenter", pause);
    card.addEventListener("mouseleave", resume);
    card.addEventListener("focusin", pause);
    card.addEventListener("focusout", resume);
    root.querySelector(".edit")?.addEventListener("click", edit);
    root.querySelector(".thumb")?.addEventListener("click", edit);
    document.addEventListener("keydown", onKey, true);
    resume();
  }

  function showResult(result: {jobId: string; save: {state: string}; copy: {state: string}; retryable?: boolean}) {
    const {host, root} = createHost();
    host.style.cssText = "all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483647;pointer-events:auto";
    const saveOk = result.save.state === "success" || result.save.state === "skipped";
    const copyOk = result.copy.state === "success" || result.copy.state === "skipped";
    const text = result.retryable === false ? l("captureFallback", "Capture failed. Try visible area or region capture.") : saveOk && copyOk ? l("resultDone", "Screenshot complete") : saveOk ? l("resultCopyFailed", "Saved; copy failed") : copyOk ? l("resultSaveFailed", "Copied; save failed") : l("resultBothFailed", "Save and copy failed");
    const showRetry = result.retryable !== false && (!saveOk || !copyOk);
    root.innerHTML = `<style>${baseStyles()}.toast{display:flex;align-items:center;gap:12px;min-width:240px;padding:13px 14px;border:1px solid #d9dee8;border-radius:10px;background:#fff;color:#172033;box-shadow:0 12px 32px rgba(17,24,39,.2);font-size:13px}.retry{margin-left:auto;border:0;border-radius:7px;padding:7px 10px;background:#2f6fed;color:#fff;cursor:pointer}@media(prefers-color-scheme:dark){.toast{border-color:#3b4556;background:#202733;color:#f7f8fa}}</style><div class="toast" role="status"><span>${text}</span>${showRetry ? '<button class="retry" type="button">重试</button>' : ""}</div>`;
    root.querySelector(".retry")?.addEventListener("click", () => void chrome.runtime.sendMessage({target: "background", type: "RETRY_OUTPUT", jobId: result.jobId}));
    window.setTimeout(() => removeActiveHost(), 3_000);
  }

  function findScrollableContainer() {
    if ((document.scrollingElement?.scrollHeight ?? 0) > window.innerHeight + 2) return null;
    return Array.from(document.querySelectorAll<HTMLElement>("body *")).find((element) => {
      const style = getComputedStyle(element);
      return /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight * 2;
    });
  }

  function fixedCandidates() {
    return Array.from(document.querySelectorAll<HTMLElement>("body *")).filter((element) => {
      if (element.dataset.easyCapture) return false;
      const position = getComputedStyle(element).position;
      return position === "fixed" || position === "sticky";
    });
  }

  function showFullpageProgress() {
    if (!fullpage) return;
    fullpage.progressHost.style.display = "block";
  }

  function hideFullpageProgress() {
    if (!fullpage) return;
    fullpage.progressHost.style.display = "none";
  }

  function resetWatchdog() {
    if (!fullpage) return;
    if (fullpage.watchdog) clearTimeout(fullpage.watchdog);
    fullpage.watchdog = window.setTimeout(() => restoreFullpage(), 5_000);
  }

  function restoreFullpage() {
    if (!fullpage) return;
    if (fullpage.watchdog) clearTimeout(fullpage.watchdog);
    const scrolling = document.scrollingElement as HTMLElement | null;
    if (scrolling) {
      scrolling.style.scrollBehavior = fullpage.scrollBehavior;
      scrolling.style.scrollSnapType = fullpage.scrollSnapType;
    }
    fullpage.hidden.forEach(({element, visibility, priority}) => element.style.setProperty("visibility", visibility, priority));
    fullpage.pauseStyle.remove();
    fullpage.progressHost.remove();
    window.scrollTo(fullpage.scrollX, fullpage.scrollY);
    fullpage = null;
  }

  async function prepareFullpage(jobId: string) {
    if (findScrollableContainer()) throw new Error("NESTED_SCROLL_CONTAINER");
    const scrolling = document.scrollingElement as HTMLElement | null;
    if (!scrolling || scrolling.scrollHeight <= window.innerHeight + 2) throw new Error("PAGE_NOT_SCROLLABLE");
    const pauseStyle = document.createElement("style");
    pauseStyle.textContent = "*{animation-play-state:paused!important;caret-color:transparent!important}html{scroll-behavior:auto!important}";
    document.documentElement.append(pauseStyle);
    const progressHost = document.createElement("div");
    progressHost.dataset.easyCapture = "true";
    progressHost.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:2147483647;display:flex;gap:10px;align-items:center;padding:10px 13px;border-radius:9px;background:#172033;color:#fff;font:13px system-ui;box-shadow:0 8px 24px rgba(0,0,0,.25)";
    progressHost.innerHTML = `<span>${l("fullpageProgress", "Capturing full page")} · 0</span><button type="button" style="border:0;border-radius:6px;padding:4px 8px;background:#fff;color:#172033;cursor:pointer">${l("cancel", "Cancel")}</button>`;
    progressHost.querySelector("button")?.addEventListener("click", () => void chrome.runtime.sendMessage({target: "background", type: "CANCEL_JOB", jobId}));
    document.documentElement.append(progressHost);
    fullpage = {jobId, scrollX: window.scrollX, scrollY: window.scrollY, scrollBehavior: scrolling.style.scrollBehavior, scrollSnapType: scrolling.style.scrollSnapType, pauseStyle, hidden: [], previousRects: new Map(), progressHost};
    scrolling.style.scrollBehavior = "auto";
    scrolling.style.scrollSnapType = "none";
    fixedCandidates().forEach((element) => fullpage?.previousRects.set(element, element.getBoundingClientRect()));
    resetWatchdog();
    return {documentHeight: scrolling.scrollHeight, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight};
  }

  async function waitForLayout() {
    await frames();
    const visibleImages = Array.from(document.images).filter((image) => {
      const rect = image.getBoundingClientRect();
      return rect.bottom >= 0 && rect.top <= window.innerHeight && !image.complete;
    });
    await Promise.race([
      Promise.all(visibleImages.map((image) => new Promise<void>((resolve) => {
        image.addEventListener("load", () => resolve(), {once: true});
        image.addEventListener("error", () => resolve(), {once: true});
      }))),
      wait(1_500)
    ]);
    await frames();
  }

  async function scrollFullpage(y: number, capturedSlices: number) {
    if (!fullpage) throw new Error("FULLPAGE_NOT_PREPARED");
    resetWatchdog();
    showFullpageProgress();
    const label = fullpage.progressHost.querySelector("span");
    if (label) label.textContent = `${l("fullpageProgress", "Capturing full page")} · ${capturedSlices + 1}`;
    window.scrollTo(0, y);
    await waitForLayout();
    const candidates = fixedCandidates();
    for (const element of candidates) {
      const rect = element.getBoundingClientRect();
      const previous = fullpage.previousRects.get(element);
      if (previous && y > 0 && Math.abs(previous.top - rect.top) <= 1 && Math.abs(previous.left - rect.left) <= 1 && !fullpage.hidden.some((item) => item.element === element)) {
        fullpage.hidden.push({element, visibility: element.style.getPropertyValue("visibility"), priority: element.style.getPropertyPriority("visibility")});
        element.style.setProperty("visibility", "hidden", "important");
      } else {
        fullpage.previousRects.set(element, rect);
      }
    }
    await frames();
    hideFullpageProgress();
    await frames();
    const scrolling = document.scrollingElement as HTMLElement;
    return {actualY: window.scrollY, documentHeight: scrolling.scrollHeight, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight};
  }

  chrome.runtime.onMessage.addListener((message: any, _sender, sendResponse) => {
    if (message?.target !== "content") return false;
    const run = async () => {
      switch (message.type) {
        case "PING": return {ok: true};
        case "START_REGION": startRegion(message.jobId); return {ok: true};
        case "SHOW_PREVIEW": showPreview(message); return {ok: true};
        case "SHOW_RESULT": showResult(message.result); return {ok: true};
        case "PREPARE_FULLPAGE": return prepareFullpage(message.jobId);
        case "SCROLL_FULLPAGE": return scrollFullpage(message.y, message.capturedSlices);
        case "RESTORE_FULLPAGE": restoreFullpage(); return {ok: true};
        default: throw new Error("UNKNOWN_CONTENT_MESSAGE");
      }
    };
    void run().then(sendResponse).catch((error: unknown) => sendResponse({error: error instanceof Error ? error.message : "CONTENT_FAILED"}));
    return true;
  });
})();
