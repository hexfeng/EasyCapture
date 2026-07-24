import {HISTORY_LIMIT} from "./constants";
import type {EditorSnapshot} from "./types";

export interface EditorHistory {
  entries: EditorSnapshot[];
  index: number;
}

export function createHistory(initial: EditorSnapshot): EditorHistory {
  return {entries: [structuredClone(initial)], index: 0};
}

export function pushHistory(history: EditorHistory, snapshot: EditorSnapshot): EditorHistory {
  const entries = [...history.entries.slice(0, history.index + 1), structuredClone(snapshot)].slice(-HISTORY_LIMIT);
  return {entries, index: entries.length - 1};
}

export function undoHistory(history: EditorHistory): EditorHistory {
  return {...history, index: Math.max(0, history.index - 1)};
}

export function redoHistory(history: EditorHistory): EditorHistory {
  return {...history, index: Math.min(history.entries.length - 1, history.index + 1)};
}

export function isDirty(history: EditorHistory): boolean {
  return history.index !== 0;
}
