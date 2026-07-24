import {StrictMode, useEffect, useState} from "react";
import {createRoot} from "react-dom/client";
import {LAST_RESULT_KEY} from "../shared/constants";
import {t} from "../shared/i18n";
import type {CaptureMode, CompletionResult} from "../shared/types";
import "../ui.css";
import "./popup.css";

const modeIcons: Record<CaptureMode, string> = {region: "⌗", visible: "▣", fullpage: "▤"};

function Popup() {
  const [shortcuts, setShortcuts] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CompletionResult | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    void Promise.all([chrome.commands.getAll(), chrome.storage.session.get(LAST_RESULT_KEY)]).then(([commands, stored]) => {
      setShortcuts(Object.fromEntries(commands.map((command) => [command.name ?? "", command.shortcut ?? ""])));
      setResult((stored[LAST_RESULT_KEY] as CompletionResult | undefined) ?? null);
    });
  }, []);

  const capture = async (mode: CaptureMode) => {
    setStatus("");
    const response = await chrome.runtime.sendMessage({target: "background", type: "START_CAPTURE", mode}) as {error?: string};
    if (response?.error) {
      setStatus(response.error === "CAPTURE_BUSY" ? t("busy") : `${t("captureFailed")}: ${response.error}`);
      return;
    }
    window.close();
  };

  const modes: Array<{mode: CaptureMode; key: string; command: string; beta?: boolean}> = [
    {mode: "region", key: "captureRegion", command: "capture-region"},
    {mode: "visible", key: "captureVisible", command: "capture-visible"},
    {mode: "fullpage", key: "captureFullpage", command: "capture-fullpage", beta: true}
  ];
  const resultOk = result && result.save.state !== "failed" && result.copy.state !== "failed";

  return <main className="popup-shell">
    <header><div className="brand"><span className="brand-mark" aria-hidden="true">⌗</span>EasyCapture</div></header>
    <section className="capture-list" aria-label="Capture modes">
      {modes.map(({mode, key, command, beta}) => <button className="capture-row" key={mode} onClick={() => void capture(mode)}>
        <span className="mode-icon" aria-hidden="true">{modeIcons[mode]}</span>
        <span className="mode-copy"><strong>{t(key)}</strong>{beta ? <small>{t("beta")}</small> : null}</span>
        <kbd>{shortcuts[command] || "—"}</kbd>
      </button>)}
    </section>
    <button className="settings-row" onClick={() => void chrome.runtime.openOptionsPage()}><span aria-hidden="true">⚙</span>{t("settings")}<span aria-hidden="true">›</span></button>
    {status ? <p className="error" role="alert">{status}</p> : null}
    <footer>
      <span className={`result-dot ${resultOk ? "ok" : result ? "bad" : ""}`} aria-hidden="true" />
      <span>{result ? `${t("lastCapture")}: ${resultOk ? "✓" : t("captureFailed")}` : t("ready")}</span>
      {result && !resultOk && result.retryable !== false ? <button onClick={() => void chrome.runtime.sendMessage({target: "background", type: "RETRY_OUTPUT", jobId: result.jobId})}>{t("retry")}</button> : null}
    </footer>
  </main>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><Popup /></StrictMode>);
