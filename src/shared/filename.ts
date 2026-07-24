import type {CaptureMode} from "./types";

const INVALID_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function sanitizeFilenamePart(value: string, fallback = "page"): string {
  const cleaned = value.replace(INVALID_CHARS, "_").replace(/\s+/g, " ").replace(/[. ]+$/g, "").trim().slice(0, 80);
  if (!cleaned) return fallback;
  return RESERVED_NAMES.test(cleaned) ? `_${cleaned}` : cleaned;
}

export function captureFilename(url: string | undefined, mode: CaptureMode, suffix = ""): string {
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const time = `${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
  let domain = "page";
  try {
    domain = new URL(url ?? "").hostname || new URL(url ?? "").protocol.replace(":", "") || "page";
  } catch {
    domain = "page";
  }
  return `EasyCapture/${date}_${time}_${sanitizeFilenamePart(domain)}_${mode}${suffix}.png`;
}
