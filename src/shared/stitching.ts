import type {CaptureSlice} from "./types";

export interface SlicePlacement {
  slice: CaptureSlice;
  sourceTop: number;
  sourceHeight: number;
  destinationY: number;
}

export function planSlicePlacements(slices: CaptureSlice[], scaleY: number, outputHeight: number): SlicePlacement[] {
  let drawnUntil = 0;
  const placements: SlicePlacement[] = [];
  for (const slice of slices) {
    const destinationStart = Math.round(slice.actualY * scaleY);
    const sourceTop = Math.max(0, drawnUntil - destinationStart);
    const sourceHeight = Math.min(slice.imageHeight - sourceTop, outputHeight - (destinationStart + sourceTop));
    if (sourceHeight <= 0) continue;
    const destinationY = destinationStart + sourceTop;
    placements.push({slice, sourceTop, sourceHeight, destinationY});
    drawnUntil = Math.max(drawnUntil, destinationY + sourceHeight);
  }
  return placements;
}
