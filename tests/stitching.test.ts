import {describe, expect, it} from "vitest";
import {planSlicePlacements} from "../src/shared/stitching";
import type {CaptureSlice} from "../src/shared/types";

const slice = (key: string, actualY: number): CaptureSlice => ({key, actualY, viewportWidth: 1000, viewportHeight: 800, imageWidth: 2000, imageHeight: 1600});

describe("slice placement", () => {
  it("crops the overlap created by the last scroll", () => {
    const placements = planSlicePlacements([slice("0", 0), slice("1", 700)], 2, 3000);
    expect(placements[1]).toMatchObject({sourceTop: 200, sourceHeight: 1400, destinationY: 1600});
  });

  it("clips the last slice to the output height", () => {
    const placements = planSlicePlacements([slice("0", 0), slice("1", 700)], 2, 2500);
    expect(placements[1].sourceHeight).toBe(900);
  });
});
