import type { Locator, Page } from "@playwright/test";

const MAGENTA_MIN_CHANNEL = 180;
const MAGENTA_MAX_GREEN = 90;
const JPEG_FILL: readonly number[] = [51, 102, 204, 255];

export const countMagenta = async (target: Locator): Promise<number> => {
  const shot = (await target.screenshot()).toString("base64");
  return target.page().evaluate(
    async ({ encoded, minChannel, maxGreen }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))], { type: "image/png" }));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      if (context === null) return -1;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      return Array.from({ length: data.length / 4 }, (_, index) => data.subarray(index * 4, index * 4 + 3)).filter(
        ([red = 0, green = 255, blue = 0]) => red > minChannel && blue > minChannel && green < maxGreen,
      ).length;
    },
    { encoded: shot, minChannel: MAGENTA_MIN_CHANNEL, maxGreen: MAGENTA_MAX_GREEN },
  );
};

export const jpegOf = async (page: Page, width: number, height: number): Promise<Buffer> => {
  const encoded = await page.evaluate(
    async ({ width: w, height: h, fill }) => {
      const surface = new OffscreenCanvas(w, h);
      const context = surface.getContext("2d");
      if (context === null) return "";
      context.putImageData(new ImageData(Uint8ClampedArray.from({ length: w * h * 4 }, (_, index) => fill[index % 4] ?? 0), w, h), 0, 0);
      const blob = await surface.convertToBlob({ type: "image/jpeg" });
      return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
    },
    { width, height, fill: JPEG_FILL },
  );
  return Buffer.from(encoded, "base64");
};
