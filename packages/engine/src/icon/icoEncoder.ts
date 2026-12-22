export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** Row-major RGBA, top-down, 4 bytes per pixel. */
  readonly data: Uint8Array;
}

/** Sizes every encoded .ico carries (#1550 minimum). */
export const ICO_SIZES = [16, 32, 48] as const;

export function encodeIco(images: RgbaImage[]): Uint8Array {
  if (images.length === 0) throw new Error("encodeIco: at least one image is required");
  for (const { width, height, data } of images) {
    if (width !== height) throw new Error(`encodeIco: image must be square, got ${width}x${height}`);
    if (data.length !== width * height * 4) {
      throw new Error(`encodeIco: data length ${data.length} does not match ${width}x${height} RGBA`);
    }
    if (width > 256 || width < 1) throw new Error(`encodeIco: width must be 1-256, got ${width}`);
  }

  const dibs = images.map(encodeDib);
  let offset = 6 + 16 * dibs.length;
  const out = new Uint8Array(dibs.reduce((n, dib) => n + dib.length, offset));
  const view = new DataView(out.buffer);
  view.setUint16(2, 1, true);
  view.setUint16(4, dibs.length, true);
  dibs.forEach((dib, i) => {
    const entry = 6 + i * 16;
    // ICONDIRENTRY stores a 256px side as 0.
    out[entry] = out[entry + 1] = images[i]!.width & 255;
    view.setUint16(entry + 4, 1, true);
    view.setUint16(entry + 6, 32, true);
    view.setUint32(entry + 8, dib.length, true);
    view.setUint32(entry + 12, offset, true);
    out.set(dib, offset);
    offset += dib.length;
  });
  return out;
}

/** BITMAPINFOHEADER, then bottom-up BGRA pixels, then a bottom-up 1-bit transparency mask (rows padded to 32 bits). */
function encodeDib({ width, height, data }: RgbaImage): Uint8Array {
  const pixelBytes = width * height * 4;
  const maskRowBytes = Math.ceil(width / 32) * 4;
  const dib = new Uint8Array(40 + pixelBytes + maskRowBytes * height);
  const view = new DataView(dib.buffer);
  view.setUint32(0, 40, true);
  view.setInt32(4, width, true);
  view.setInt32(8, height * 2, true);
  view.setUint16(12, 1, true);
  view.setUint16(14, 32, true);
  view.setUint32(20, dib.length - 40, true);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = ((height - 1 - y) * width + x) * 4;
      const d = 40 + (y * width + x) * 4;
      dib[d] = data[s + 2]!;
      dib[d + 1] = data[s + 1]!;
      dib[d + 2] = data[s]!;
      dib[d + 3] = data[s + 3]!;
      if (data[s + 3]! < 128) {
        const m = 40 + pixelBytes + y * maskRowBytes + (x >> 3);
        dib[m] = dib[m]! | (0x80 >> (x & 7));
      }
    }
  }
  return dib;
}

export function scaleRgba(src: RgbaImage, size: number): RgbaImage {
  if (src.width === size && src.height === size) return src;
  const data = new Uint8Array(size * size * 4);
  const nearest = (i: number, extent: number): number => Math.min(extent - 1, Math.floor((i * extent) / size));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = (nearest(y, src.height) * src.width + nearest(x, src.width)) * 4;
      data.set(src.data.subarray(s, s + 4), (y * size + x) * 4);
    }
  }
  return { width: size, height: size, data };
}

export function encodeIconSet(src: RgbaImage): Uint8Array {
  return encodeIco(ICO_SIZES.map((size) => scaleRgba(src, size)));
}
