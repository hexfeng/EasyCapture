import {StrictMode, useEffect, useState} from "react";
import {createRoot} from "react-dom/client";
import {DEFAULT_SETTINGS} from "../shared/constants";
import {t} from "../shared/i18n";
import {getSettings, saveSettings} from "../shared/settings";
import type {UserSettings} from "../shared/types";
import "../ui.css";
import "./settings.css";

function Settings() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [saved, setSaved] = useState(false);
  useEffect(() => { void getSettings().then(setSettings); }, []);
  const update = (next: UserSettings) => {
    setSettings(next);
    setSaved(true);
    void saveSettings(next).finally(() => window.setTimeout(() => setSaved(false), 1_200));
  };
  const toggle = (key: "autoCopy" | "saveOriginalWhenEdited") => update({...settings, [key]: !settings[key]});

  return <main className="settings-shell">
    <aside><div className="brand"><span className="brand-mark" aria-hidden="true">⌗</span>EasyCapture</div><nav><a href="#capture">{t("afterCapture")}</a><a href="#shortcuts">{t("shortcuts")}</a><a href="#privacy">{t("localPrivacy")}</a></nav></aside>
    <section className="settings-content">
      <header><h1>{t("settings")}</h1><span role="status">{saved ? "✓" : ""}</span></header>
      <div className="settings-group" id="capture">
        <label className="setting"><span><strong>{t("afterCapture")}</strong></span><select value={settings.afterCapture} onChange={(event) => update({...settings, afterCapture: event.target.value as UserSettings["afterCapture"]})}><option value="preview">{t("previewThenExport")}</option><option value="edit">{t("alwaysEdit")}</option></select></label>
        <button className="setting switch-row" role="switch" aria-checked={settings.autoCopy} onClick={() => toggle("autoCopy")}><span><strong>{t("autoCopy")}</strong></span><span className={`switch ${settings.autoCopy ? "on" : ""}`} aria-hidden="true"><span /></span></button>
        <button className="setting switch-row" role="switch" aria-checked={settings.saveOriginalWhenEdited} onClick={() => toggle("saveOriginalWhenEdited")}><span><strong>{t("saveOriginal")}</strong></span><span className={`switch ${settings.saveOriginalWhenEdited ? "on" : ""}`} aria-hidden="true"><span /></span></button>
      </div>
      <div className="settings-group" id="shortcuts"><div className="setting"><span><strong>{t("shortcuts")}</strong></span><button className="link" onClick={() => void chrome.tabs.create({url: "chrome://extensions/shortcuts"})}>{t("editShortcuts")} ↗</button></div></div>
      <div className="settings-group" id="privacy"><div className="setting privacy"><span><strong>{t("localPrivacy")}</strong><small>{t("privacyCopy")}</small></span></div></div>
      <button className="reset secondary" onClick={() => update(DEFAULT_SETTINGS)}>{t("clearSettings")}</button>
    </section>
  </main>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><Settings /></StrictMode>);
