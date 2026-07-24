export interface ExportPolicyInput {
  originalKey: string;
  annotatedKey?: string;
  edited: boolean;
  containsRedaction: boolean;
  requestedKeepOriginal?: boolean;
  defaultKeepOriginal: boolean;
}

export interface ExportItem {
  key: string;
  suffix: "" | "_original" | "_annotated";
}

export function exportPlan(input: ExportPolicyInput): {finalKey: string; downloads: ExportItem[]} {
  const edited = input.edited && Boolean(input.annotatedKey);
  if (!edited) return {finalKey: input.originalKey, downloads: [{key: input.originalKey, suffix: ""}]};
  const finalKey = input.annotatedKey!;
  const keepOriginal = input.containsRedaction
    ? input.requestedKeepOriginal === true
    : input.requestedKeepOriginal ?? input.defaultKeepOriginal;
  return {
    finalKey,
    downloads: [...(keepOriginal ? [{key: input.originalKey, suffix: "_original" as const}] : []), {key: finalKey, suffix: "_annotated"}]
  };
}

export function pendingDownloads(required: ExportItem[], savedKeys: Iterable<string>): ExportItem[] {
  const saved = new Set(savedKeys);
  return required.filter(({key}) => !saved.has(key));
}
