import {selectionToImageRect} from "./shared/coordinates";
import {planSlicePlacements} from "./shared/stitching";
import {deleteBlob, getBlob, putBlob} from "./shared/storage";
import type {CaptureSlice, OffscreenMessage, SelectionRect} from "./shared/types";

const objectUrls = new Set<string>();

async function copyImage(key: string): Promise<void> {
  const bitmap = await createImageBitmap(await getBlob(key));
  const container = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();
  container.contentEditable = "true";
  container.append(canvas);
  document.body.append(container);
  try {
    const selection = document.getSelection();
    const range = document.createRange();
    range.selectNode(canvas);
    selection?.removeAllRanges();
    selection?.addRange(range);
    if (!document.execCommand("copy")) throw new Error("CLIPBOARD_WRITE_FAILED");
  } finally {
    document.getSelection()?.removeAllRanges();
    container.remove();
  }
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("IMAGE_ENCODE_FAILED")), "image/png");
  });
}

async function cropImage(sourceKey: string, outputKey: string, rect: SelectionRect) {
  const source = await getBlob(sourceKey);
  const image = await createImageBitmap(source);
  const crop = selectionToImageRect(rect, image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = crop.width;
  canvas.height = crop.height;
  canvas.getContext("2d", {alpha: false})?.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
  image.close();
  const blob = await canvasBlob(canvas);
  await putBlob(outputKey, blob);
  return {width: crop.width, height: crop.height};
}

async function stitchImages(outputKey: string, slices: CaptureSlice[], documentHeight: number) {
  if (!slices.length) throw new Error("NO_SLICES");
  const firstBlob = await getBlob(slices[0].key);
  const firstImage = await createImageBitmap(firstBlob);
  const scaleY = firstImage.height / slices[0].viewportHeight;
  const outputHeight = Math.min(Math.round(documentHeight * scaleY), 32_000);
  const canvas = document.createElement("canvas");
  canvas.width = firstImage.width;
  canvas.height = outputHeight;
  const context = canvas.getContext("2d", {alpha: false});
  if (!context) throw new Error("CANVAS_CONTEXT_FAILED");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  const placements = planSlicePlacements(slices, scaleY, canvas.height);
  for (let index = 0; index < placements.length; index += 1) {
    const {slice, sourceTop, sourceHeight, destinationY} = placements[index];
    const image = index === 0 ? firstImage : await createImageBitmap(await getBlob(slice.key));
    context.drawImage(image, 0, sourceTop, image.width, sourceHeight, 0, destinationY, canvas.width, sourceHeight);
    image.close();
  }

  await putBlob(outputKey, await canvasBlob(canvas));
  await Promise.allSettled(slices.map((slice) => deleteBlob(slice.key)));
  return {width: canvas.width, height: canvas.height};
}

async function createThumbnail(key: string) {
  const image = await createImageBitmap(await getBlob(key));
  const scale = Math.min(1, 240 / image.width, 140 / image.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d", {alpha: false})?.drawImage(image, 0, 0, canvas.width, canvas.height);
  const dimensions = {width: image.width, height: image.height};
  image.close();
  return {thumbnail: canvas.toDataURL("image/png"), ...dimensions};
}

async function handleMessage(message: OffscreenMessage) {
  switch (message.type) {
    case "CROP_IMAGE":
      return cropImage(message.sourceKey, message.outputKey, message.rect);
    case "STITCH_IMAGES":
      return stitchImages(message.outputKey, message.slices, message.documentHeight);
    case "CREATE_THUMBNAIL":
      return createThumbnail(message.key);
    case "CREATE_OBJECT_URL": {
      const url = URL.createObjectURL(await getBlob(message.key));
      objectUrls.add(url);
      return {url};
    }
    case "REVOKE_OBJECT_URL":
      URL.revokeObjectURL(message.url);
      objectUrls.delete(message.url);
      return {ok: true};
    case "COPY_IMAGE": {
      await copyImage(message.key);
      return {ok: true};
    }
  }
}

chrome.runtime.onMessage.addListener((message: OffscreenMessage, _sender, sendResponse) => {
  if (message?.target !== "offscreen") return false;
  void handleMessage(message).then(sendResponse).catch((error: unknown) => sendResponse({error: error instanceof Error ? error.message : "OFFSCREEN_FAILED"}));
  return true;
});
