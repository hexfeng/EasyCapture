import {describe, expect, it} from "vitest";
import {exportPlan, pendingDownloads} from "../src/shared/export-policy";

describe("export policy", () => {
  it("does not save an unredacted original by default", () => {
    expect(exportPlan({originalKey: "o", annotatedKey: "a", edited: true, containsRedaction: true, defaultKeepOriginal: true}).downloads).toEqual([{key: "a", suffix: "_annotated"}]);
  });

  it("allows explicit original retention after redaction", () => {
    expect(exportPlan({originalKey: "o", annotatedKey: "a", edited: true, containsRedaction: true, requestedKeepOriginal: true, defaultKeepOriginal: false}).downloads).toHaveLength(2);
  });

  it("does not retry successful downloads", () => {
    const items = [{key: "o", suffix: "_original" as const}, {key: "a", suffix: "_annotated" as const}];
    expect(pendingDownloads(items, ["o"])).toEqual([items[1]]);
  });
});
