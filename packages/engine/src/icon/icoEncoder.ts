// Multi-size Windows .ico encoder (#1550).
//
// Encodes RGBA pixel data into a real Windows .ico file with 16/32/48px
// entries (the minimum the issue requires). Each entry is a 32-bit BGRA
// DIB with an AND mask derived from the alpha channel.
//
// The .ico format:
//   ICONDIR (6 bytes): reserved=0, type=1, count
//   ICONDIRENTRY (16 bytes each): width, height, colors=0, reserved=0,
//     planes=1, bitCount=32, bytesInRes, imageOffset
//   Per image: BITMAPINFOHEADER (40 bytes) + XOR mask (BGRA, bottom-up
//     rows) + AND mask (1-bit, bottom-up, row-padded to 32 bits)

export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** Row-major RGBA, top-down, 4 bytes per pixel. */
  readonly data: Uint8Array;
}

/** The icon sizes every encoded .ico carries (issue #1550 minimum). */
export const ICO_SIZES = [16, 32, 48] as const;

/**
 * Encode RGBA images into a Windows .ico file.
 *
 * Each input image is used at its native size; callers typically pass
 * 16/32/48px variants (see `scaleRgba` for resampling). Images must be
 * square. Returns the .ico file bytes.
 */
export function encodeIco(images: RgbaImage[]): Uint8Array {
  if (images.length === 0) throw new Error("encodeIco: at least one image is required");
  for (const { width, height, data } of images) {
    if (width !== height) throw new Error(`encodeIco: image must be square, got ${width}x${height}`);
    if (data.length !== width * height * 4) {
      throw new Error(`encodeIco: data length ${data.length} does not match ${width}x${height} RGBA`);
    }
    if (width > 256 || width < 1) throw new Error(`encodeIco: width must be 1-256, got ${width}`);
  }

  // Encode each image's DIB first so we know the offsets.
  const dibs = images.map(encodeDib);
  let offset = 6 + 16 * dibs.length;
  const out = new Uint8Array(dibs.reduce((n, dib) => n + dib.length, offset));
  const view = new DataView(out.buffer);
  // ICONDIR: reserved=0, type=1 (.ico), count.
  view.setUint16(2, 1, true);
  view.setUint16(4, dibs.length, true);
  dibs.forEach((dib, i) => {
    const entry = 6 + i * 16;
    // ICONDIRENTRY stores a 256px side as 0.
    out[entry] = out[entry + 1] = images[i]!.width & 255;
    view.setUint16(entry + 4, 1, true); // planes
    view.setUint16(entry + 6, 32, true); // bit count
    view.setUint32(entry + 8, dib.length, true); // bytes in resource
    view.setUint32(entry + 12, offset, true); // image offset
    out.set(dib, offset);
    offset += dib.length;
  });
  return out;
}

/**
 * Encode one RGBA image as a 32-bit DIB: BITMAPINFOHEADER + XOR mask
 * (BGRA, bottom-up) + AND mask (1-bit transparency, bottom-up,
 * rows padded to 32-bit boundaries).
 */
function encodeDib({ width, height, data }: RgbaImage): Uint8Array {
  const pixelBytes = width * height * 4;
  const maskRowBytes = Math.ceil(width / 32) * 4;
  const dib = new Uint8Array(40 + pixelBytes + maskRowBytes * height);
  const view = new DataView(dib.buffer);
  // BITMAPINFOHEADER (compression BI_RGB, ppm and color counts stay 0).
  view.setUint32(0, 40, true); // header size
  view.setInt32(4, width, true);
  view.setInt32(8, height * 2, true); // height x2: XOR + AND masks
  view.setUint16(12, 1, true); // planes
  view.setUint16(14, 32, true); // bit count
  view.setUint32(20, dib.length - 40, true); // image size

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // XOR mask: BGRA, bottom-up rows (source is top-down RGBA).
      const s = ((height - 1 - y) * width + x) * 4;
      const d = 40 + (y * width + x) * 4;
      dib[d] = data[s + 2]!;
      dib[d + 1] = data[s + 1]!;
      dib[d + 2] = data[s]!;
      dib[d + 3] = data[s + 3]!;
      // AND mask: 1 = transparent, from alpha < 128. Bottom-up, 32-bit padded rows.
      if (data[s + 3]! < 128) {
        const m = 40 + pixelBytes + y * maskRowBytes + (x >> 3);
        dib[m] = dib[m]! | (0x80 >> (x & 7));
      }
    }
  }
  return dib;
}

/**
 * Nearest-neighbor resample of RGBA pixel data to a square size.
 * Used to derive the 16/32/48px icon variants from a single source image.
 */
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

/**
 * Encode a single source image into a multi-size .ico with the
 * standard 16/32/48px entries (issue #1550 minimum).
 */
export function encodeIconSet(src: RgbaImage): Uint8Array {
  return encodeIco(ICO_SIZES.map((size) => scaleRgba(src, size)));
}
