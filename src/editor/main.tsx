import {StrictMode, useCallback, useEffect, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {Canvas, FabricImage, FabricObject, Group, IText, Line, PencilBrush, Rect, Triangle, util} from "fabric";
import {createHistory, isDirty, pushHistory, redoHistory, undoHistory, type EditorHistory} from "../shared/history";
import {t} from "../shared/i18n";
import {getSettings} from "../shared/settings";
import {getBlob, putBlob} from "../shared/storage";
import type {EditorSnapshot} from "../shared/types";
import "../ui.css";
import "./editor.css";

type Tool = "select" | "rectangle" | "arrow" | "text" | "pen" | "redact" | "crop";
type TaggedObject = FabricObject & {kind?: Tool | "base"};
type FabricPointer = Parameters<Canvas["getScenePoint"]>[0];

const EMPTY_SNAPSHOT: EditorSnapshot = {objects: [], crop: null};
const tools: Array<{id: Tool; icon: string; label: string}> = [
  {id: "select", icon: "⌗", label: "select"}, {id: "rectangle", icon: "□", label: "rectangle"},
  {id: "arrow", icon: "↗", label: "arrow"}, {id: "text", icon: "T", label: "text"},
  {id: "pen", icon: "✎", label: "pen"}, {id: "redact", icon: "■", label: "redact"},
  {id: "crop", icon: "⌑", label: "crop"}
];

function tagged(object: FabricObject, kind: TaggedObject["kind"]): TaggedObject {
  (object as TaggedObject).kind = kind;
  return object as TaggedObject;
}

function Editor() {
  const jobId = new URLSearchParams(location.search).get("job") ?? "";
  const canvasElement = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<Canvas | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const scaleRef = useRef<HTMLDivElement>(null);
  const imageUrlRef = useRef<string | null>(null);
  const restoring = useRef(false);
  const drawing = useRef<{startX: number; startY: number; object: TaggedObject} | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [color, setColor] = useState("#ef2b2d");
  const [lineWidth, setLineWidth] = useState(3);
  const [fontSize, setFontSize] = useState(28);
  const [zoom, setZoom] = useState(1);
  const [dimensions, setDimensions] = useState({width: 0, height: 0});
  const [history, setHistory] = useState<EditorHistory>(() => createHistory(EMPTY_SNAPSHOT));
  const historyRef = useRef(history);
  const [containsRedaction, setContainsRedaction] = useState(false);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => { historyRef.current = history; }, [history]);

  const snapshot = useCallback((): EditorSnapshot => {
    const canvas = canvasRef.current;
    if (!canvas) return EMPTY_SNAPSHOT;
    const objects = canvas.getObjects().filter((item) => !["base", "crop"].includes((item as TaggedObject).kind ?? "")).map((item) => item.toObject(["kind"]));
    const cropObject = canvas.getObjects().find((item) => (item as TaggedObject).kind === "crop");
    const crop = cropObject ? {x: cropObject.left, y: cropObject.top, width: cropObject.getScaledWidth(), height: cropObject.getScaledHeight()} : null;
    return {objects, crop};
  }, []);

  const updateDerived = useCallback(() => {
    const redacted = canvasRef.current?.getObjects().some((item) => (item as TaggedObject).kind === "redact") ?? false;
    setContainsRedaction(redacted);
  }, []);

  const commit = useCallback(() => {
    if (restoring.current) return;
    setHistory((current) => {
      const next = pushHistory(current, snapshot());
      historyRef.current = next;
      return next;
    });
    updateDerived();
  }, [snapshot, updateDerived]);

  const applySnapshot = useCallback(async (next: EditorHistory) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    restoring.current = true;
    canvas.getObjects().filter((item) => (item as TaggedObject).kind !== "base").forEach((item) => canvas.remove(item));
    const current = next.entries[next.index];
    const objects = await util.enlivenObjects<FabricObject>(current.objects as object[]);
    objects.forEach((object) => canvas.add(object));
    if (current.crop) {
      canvas.add(tagged(new Rect({left: current.crop.x, top: current.crop.y, width: current.crop.width, height: current.crop.height, fill: "rgba(47,111,237,.08)", stroke: "#2f6fed", strokeWidth: 2, strokeDashArray: [8, 6], transparentCorners: false}), "crop"));
    }
    canvas.requestRenderAll();
    restoring.current = false;
    historyRef.current = next;
    setHistory(next);
    updateDerived();
  }, [updateDerived]);

  useEffect(() => {
    if (!jobId || !canvasElement.current) { setError(t("editorError")); setLoading(false); return; }
    const canvas = new Canvas(canvasElement.current, {selection: true, preserveObjectStacking: true});
    canvasRef.current = canvas;
    let disposed = false;
    void Promise.all([getBlob(`${jobId}:original`), getSettings()]).then(async ([blob, settings]) => {
      if (disposed) return;
      setKeepOriginal(settings.saveOriginalWhenEdited);
      const url = URL.createObjectURL(blob);
      imageUrlRef.current = url;
      const imageElement = new Image();
      imageElement.src = url;
      await imageElement.decode();
      if (disposed) return;
      canvas.setDimensions({width: imageElement.naturalWidth, height: imageElement.naturalHeight});
      const base = tagged(new FabricImage(imageElement, {left: 0, top: 0, selectable: false, evented: false}), "base");
      canvas.add(base);
      canvas.sendObjectToBack(base);
      setDimensions({width: imageElement.naturalWidth, height: imageElement.naturalHeight});
      const viewport = viewportRef.current;
      if (viewport) setZoom(Math.min(1, (viewport.clientWidth - 96) / imageElement.naturalWidth, (viewport.clientHeight - 96) / imageElement.naturalHeight));
      setLoading(false);
    }).catch((reason: unknown) => { setError(reason instanceof Error ? reason.message : t("editorError")); setLoading(false); });

    canvas.on("object:modified", commit);
    canvas.on("path:created", ({path}) => { if (path) tagged(path, "pen"); commit(); });
    canvas.on("text:editing:exited", commit);
    return () => {
      disposed = true;
      imageUrlRef.current && URL.revokeObjectURL(imageUrlRef.current);
      canvas.dispose();
      canvasRef.current = null;
    };
  }, [commit, jobId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.isDrawingMode = tool === "pen";
    canvas.selection = tool === "select";
    canvas.skipTargetFind = tool !== "select" && tool !== "pen";
    if (tool === "pen") {
      const brush = new PencilBrush(canvas);
      brush.color = color;
      brush.width = lineWidth;
      canvas.freeDrawingBrush = brush;
    }
    canvas.defaultCursor = tool === "select" ? "default" : "crosshair";
    canvas.getObjects().forEach((object) => {
      if ((object as TaggedObject).kind !== "base") object.set({selectable: tool === "select", evented: tool === "select"});
    });
    canvas.requestRenderAll();
  }, [color, lineWidth, tool, loading]);

  useEffect(() => {
    const scale = scaleRef.current;
    const container = scale?.querySelector<HTMLElement>(".canvas-container");
    if (!scale || !container || !dimensions.width) return;
    container.style.transformOrigin = "top left";
    container.style.transform = `scale(${zoom})`;
    scale.style.width = `${dimensions.width * zoom}px`;
    scale.style.height = `${dimensions.height * zoom}px`;
  }, [dimensions, zoom, loading]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || loading) return;
    let preview: TaggedObject | null = null;
    const down = (event: {e: FabricPointer}) => {
      if (["select", "pen"].includes(tool)) return;
      const point = canvas.getScenePoint(event.e);
      if (tool === "text") {
        const textObject = new IText(t("text"), {left: point.x, top: point.y, fill: color, fontSize, fontFamily: "Inter, system-ui", editable: true});
        tagged(textObject, "text");
        canvas.add(textObject);
        canvas.setActiveObject(textObject);
        textObject.enterEditing();
        commit();
        return;
      }
      if (tool === "arrow") {
        const line = new Line([0, 0, 1, 0], {stroke: color, strokeWidth: lineWidth});
        const head = new Triangle({left: 1, top: 0, width: 14 + lineWidth, height: 16 + lineWidth, fill: color, angle: 90, originX: "center", originY: "center"});
        preview = tagged(new Group([line, head], {left: point.x, top: point.y}), "arrow");
      } else {
        const isRedaction = tool === "redact";
        preview = tagged(new Rect({left: point.x, top: point.y, width: 1, height: 1, fill: isRedaction ? "#111820" : tool === "crop" ? "rgba(47,111,237,.08)" : "transparent", stroke: isRedaction ? "#111820" : tool === "crop" ? "#2f6fed" : color, strokeWidth: lineWidth, strokeDashArray: tool === "crop" ? [8, 6] : undefined, transparentCorners: false}), tool);
        if (tool === "crop") canvas.getObjects().filter((item) => (item as TaggedObject).kind === "crop").forEach((item) => canvas.remove(item));
      }
      canvas.add(preview);
      drawing.current = {startX: point.x, startY: point.y, object: preview};
    };
    const move = (event: {e: FabricPointer}) => {
      const current = drawing.current;
      if (!current) return;
      const point = canvas.getScenePoint(event.e);
      const left = Math.min(current.startX, point.x);
      const top = Math.min(current.startY, point.y);
      const width = Math.max(1, Math.abs(point.x - current.startX));
      const height = Math.max(1, Math.abs(point.y - current.startY));
      if (tool === "arrow") {
        const dx = point.x - current.startX;
        const dy = point.y - current.startY;
        const length = Math.max(1, Math.hypot(dx, dy));
        canvas.remove(current.object);
        const line = new Line([0, 0, length, 0], {stroke: color, strokeWidth: lineWidth});
        const head = new Triangle({left: length, top: 0, width: 14 + lineWidth, height: 16 + lineWidth, fill: color, angle: 90, originX: "center", originY: "center"});
        const arrow = tagged(new Group([line, head], {left: current.startX, top: current.startY, angle: Math.atan2(dy, dx) * 180 / Math.PI}), "arrow");
        canvas.add(arrow);
        current.object = arrow;
      } else {
        current.object.set({left, top, width, height});
      }
      current.object.setCoords();
      canvas.requestRenderAll();
    };
    const up = () => {
      if (!drawing.current) return;
      drawing.current = null;
      if (tool === "redact") setKeepOriginal(false);
      commit();
      setTool("select");
    };
    canvas.on("mouse:down", down);
    canvas.on("mouse:move", move);
    canvas.on("mouse:up", up);
    return () => { canvas.off("mouse:down", down); canvas.off("mouse:move", move); canvas.off("mouse:up", up); };
  }, [color, commit, fontSize, lineWidth, loading, tool]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Delete" || event.key === "Backspace") {
        if ((event.target as HTMLElement)?.matches("input,textarea,[contenteditable=true]")) return;
        const canvas = canvasRef.current;
        const active = canvas?.getActiveObjects() ?? [];
        if (active.length) { active.forEach((object) => canvas?.remove(object)); canvas?.discardActiveObject(); commit(); }
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        const next = event.shiftKey ? redoHistory(historyRef.current) : undoHistory(historyRef.current);
        void applySnapshot(next);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [applySnapshot, commit]);

  const undo = () => void applySnapshot(undoHistory(historyRef.current));
  const redo = () => void applySnapshot(redoHistory(historyRef.current));
  const fit = () => {
    const viewport = viewportRef.current;
    if (viewport && dimensions.width) setZoom(Math.min(1, (viewport.clientWidth - 96) / dimensions.width, (viewport.clientHeight - 96) / dimensions.height));
  };

  const updateActive = (property: "stroke" | "strokeWidth" | "fontSize", value: string | number) => {
    const active = canvasRef.current?.getActiveObject() as TaggedObject | undefined;
    if (!active || active.kind === "base") return;
    if (property === "stroke" && active.kind === "text") active.set("fill", value);
    else active.set(property, value);
    active.setCoords();
    canvasRef.current?.requestRenderAll();
    commit();
  };

  const finish = async () => {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    try {
      const dirty = isDirty(historyRef.current);
      let annotatedKey: string | undefined;
      if (dirty) {
        const cropObject = canvas.getObjects().find((item) => (item as TaggedObject).kind === "crop");
        cropObject?.set("visible", false);
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        const full = canvas.toCanvasElement(1);
        let output = full;
        if (cropObject) {
          const x = Math.max(0, Math.round(cropObject.left));
          const y = Math.max(0, Math.round(cropObject.top));
          const width = Math.min(full.width - x, Math.round(cropObject.getScaledWidth()));
          const height = Math.min(full.height - y, Math.round(cropObject.getScaledHeight()));
          output = document.createElement("canvas");
          output.width = width;
          output.height = height;
          output.getContext("2d")?.drawImage(full, x, y, width, height, 0, 0, width, height);
        }
        const blob = await new Promise<Blob>((resolve, reject) => output.toBlob((value) => value ? resolve(value) : reject(new Error("EXPORT_FAILED")), "image/png"));
        annotatedKey = `${jobId}:annotated`;
        await putBlob(annotatedKey, blob);
      }
      const response = await chrome.runtime.sendMessage({target: "background", type: "EDITOR_COMPLETE", jobId, annotatedKey, edited: dirty, containsRedaction, keepOriginal}) as {error?: string};
      if (response?.error) throw new Error(response.error);
      window.close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "EXPORT_FAILED");
      setSaving(false);
    }
  };

  return <main className="editor-shell">
    <header className="editor-topbar"><div className="brand"><span className="brand-mark" aria-hidden="true">⌗</span>EasyCapture</div><div className="history-controls"><button className="secondary" onClick={undo} disabled={history.index === 0}>↶ {t("undo")}</button><button className="secondary" onClick={redo} disabled={history.index >= history.entries.length - 1}>↷ {t("redo")}</button></div><div className="zoom-controls"><button className="secondary" onClick={() => setZoom((value) => Math.max(.1, value - .1))}>−</button><span>{Math.round(zoom * 100)}%</span><button className="secondary" onClick={() => setZoom((value) => Math.min(3, value + .1))}>＋</button><button className="secondary fit" onClick={fit}>{t("fit")}</button></div><button className="primary finish" onClick={() => void finish()} disabled={saving}>{saving ? "…" : t("finish")}</button></header>
    <aside className="toolrail" aria-label="Annotation tools">{tools.map((item) => <button key={item.id} className={tool === item.id ? "active" : ""} aria-pressed={tool === item.id} onClick={() => setTool(item.id)}><span aria-hidden="true">{item.icon}</span><small>{t(item.label)}</small></button>)}</aside>
    <section className="canvas-area" ref={viewportRef}>
      {loading ? <p className="loading">{t("loading")}</p> : null}
      {error ? <p className="editor-error" role="alert">{error}</p> : null}
      <div className="canvas-scale" ref={scaleRef}><canvas ref={canvasElement} /></div>
      {!loading ? <div className="property-bar"><label>{t("color")}<input type="color" value={color} onChange={(event) => { setColor(event.target.value); updateActive("stroke", event.target.value); }} /></label><label>{t("lineWidth")}<select value={lineWidth} onChange={(event) => { const value = Number(event.target.value); setLineWidth(value); updateActive("strokeWidth", value); }}>{[2,3,5,8].map((value) => <option key={value}>{value}</option>)}</select></label><label>{t("fontSize")}<select value={fontSize} onChange={(event) => { const value = Number(event.target.value); setFontSize(value); updateActive("fontSize", value); }}>{[18,24,28,36,48].map((value) => <option key={value}>{value}</option>)}</select></label></div> : null}
      {isDirty(history) ? <label className="keep-original"><input type="checkbox" checked={keepOriginal} onChange={(event) => setKeepOriginal(event.target.checked)} />{containsRedaction ? t("keepUnredacted") : t("saveOriginal")}</label> : null}
    </section>
  </main>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><Editor /></StrictMode>);
