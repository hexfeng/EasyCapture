import {describe, expect, it} from "vitest";
import {captureFilename, sanitizeFilenamePart} from "../src/shared/filename";

describe("filename", () => {
  it("cleans illegal and reserved Windows names", () => {
    expect(sanitizeFilenamePart("a<b>:c?. ")).toBe("a_b__c_");
    expect(sanitizeFilenamePart("CON")).toBe("_CON");
  });

  it("uses a safe fallback for restricted URLs", () => {
    expect(captureFilename("chrome://extensions", "visible")).toMatch(/^EasyCapture\/\d{4}-\d{2}-\d{2}_\d{6}_extensions_visible\.png$/);
    expect(captureFilename(undefined, "region")).toContain("_page_region.png");
  });
});
