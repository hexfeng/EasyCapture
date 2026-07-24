import {describe, expect, it} from "vitest";
import {selectionToImageRect} from "../src/shared/coordinates";

describe("selectionToImageRect", () => {
  it("uses actual screenshot scale instead of assuming DPR", () => {
    expect(selectionToImageRect({x: 100, y: 50, width: 200, height: 100, viewportWidth: 1000, viewportHeight: 500, visualOffsetX: 0, visualOffsetY: 0}, 1500, 750)).toEqual({x: 150, y: 75, width: 300, height: 150});
  });

  it("clamps a selection at the image edge", () => {
    expect(selectionToImageRect({x: 990, y: 490, width: 30, height: 30, viewportWidth: 1000, viewportHeight: 500, visualOffsetX: 0, visualOffsetY: 0}, 1000, 500)).toEqual({x: 990, y: 490, width: 10, height: 10});
  });

  it("includes Visual Viewport offsets before applying independent scales", () => {
    expect(selectionToImageRect({x: 10, y: 20, width: 50, height: 40, viewportWidth: 500, viewportHeight: 400, visualOffsetX: 25, visualOffsetY: 10}, 1000, 600)).toEqual({x: 70, y: 45, width: 100, height: 60});
  });
});
