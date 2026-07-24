import type {SelectionRect} from "./types";

export function selectionToImageRect(rect: SelectionRect, imageWidth: number, imageHeight: number) {
  const scaleX = imageWidth / rect.viewportWidth;
  const scaleY = imageHeight / rect.viewportHeight;
  const x = Math.max(0, Math.round((rect.x + rect.visualOffsetX) * scaleX));
  const y = Math.max(0, Math.round((rect.y + rect.visualOffsetY) * scaleY));
  return {
    x: Math.min(x, imageWidth - 1),
    y: Math.min(y, imageHeight - 1),
    width: Math.max(1, Math.min(Math.round(rect.width * scaleX), imageWidth - x)),
    height: Math.max(1, Math.min(Math.round(rect.height * scaleY), imageHeight - y))
  };
}
