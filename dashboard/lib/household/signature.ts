/**
 * Turns a photo or scan of a signature into clean ink on a clear background, cropped to the ink,
 * so it prints crisply on a white PDF: the paper's colour and shadows are removed, faint strokes
 * are darkened, and empty margins are cut away. Works on raw RGBA pixels, so the browser (canvas)
 * and the server can both use it.
 */
export function cleanSignature(pixels: Uint8ClampedArray | Uint8Array, width: number, height: number): { pixels: Uint8ClampedArray; width: number; height: number } | null {
  const luminance = (i: number) => 0.299 * pixels[i]! + 0.587 * pixels[i + 1]! + 0.114 * pixels[i + 2]!;

  // The paper's brightness, from the brightest tenth of the image, so a shadow in one corner doesn't count.
  const sample: number[] = [];
  const step = Math.max(1, Math.floor((width * height) / 20000));
  for (let p = 0; p < width * height; p += step) if (pixels[p * 4 + 3]! > 0) sample.push(luminance(p * 4));
  if (!sample.length) return null;
  sample.sort((a, b) => b - a);
  const paper = sample[Math.floor(sample.length * 0.1)]!;

  const out = new Uint8ClampedArray(width * height * 4);
  let top = height, left = width, bottom = -1, right = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (pixels[i + 3]! === 0) continue;
      // Ink is clearly darker than the paper. The edge of a stroke fades in, so it stays smooth.
      const darkness = paper - luminance(i);
      const alpha = Math.min(1, Math.max(0, (darkness - 25) / 55));
      if (alpha <= 0) continue;
      // Keep the ink's colour but make it deeper, so a light pen still prints well.
      out[i] = pixels[i]! * 0.55;
      out[i + 1] = pixels[i + 1]! * 0.55;
      out[i + 2] = pixels[i + 2]! * 0.7;
      out[i + 3] = Math.round(alpha * (pixels[i + 3]! / 255) * 255);
      if (alpha > 0.5) {
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
  }
  if (bottom < 0) return null;

  const pad = Math.round(Math.max(right - left, bottom - top) * 0.04) + 2;
  const x0 = Math.max(0, left - pad), y0 = Math.max(0, top - pad);
  const w = Math.min(width, right + pad + 1) - x0, h = Math.min(height, bottom + pad + 1) - y0;
  const cropped = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) cropped.set(out.subarray(((y0 + y) * width + x0) * 4, ((y0 + y) * width + x0 + w) * 4), y * w * 4);
  return { pixels: cropped, width: w, height: h };
}
