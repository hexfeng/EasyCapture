import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";

const manifest = JSON.parse(readFileSync(new URL("../public/manifest.json", import.meta.url), "utf8"));

describe("manifest permissions", () => {
  it("keeps the approved minimum and permission boundary", () => {
    expect(manifest.minimum_chrome_version).toBe("116");
    expect(manifest.permissions).toEqual(["activeTab", "scripting", "downloads", "storage", "offscreen", "clipboardWrite"]);
    expect(manifest.host_permissions).toBeUndefined();
  });
});
