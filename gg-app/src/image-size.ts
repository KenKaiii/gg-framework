import type { CSSProperties } from "react";

// A data image's pixel size, read from its header before it decodes, so its
// box can be reserved at the size it will show: a restored chat full of
// screenshots then lays out once, instead of growing (and jumping) as each loads.

export interface ImageSize {
  width: number;
  height: number;
}

/** How much of a JPEG is searched for its size (EXIF and tables come first). */
const JPEG_SCAN_BYTES = 64 * 1024;

function headBytes(src: string, bytes: number): Uint8Array | null {
  if (!src.startsWith("data:image/")) return null;
  const comma = src.indexOf(",");
  if (comma < 0 || !src.slice(0, comma).endsWith(";base64")) return null;
  const chars = Math.ceil(bytes / 3) * 4;
  try {
    const bin = atob(src.slice(comma + 1, comma + 1 + chars));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

const ascii = (b: Uint8Array, at: number, text: string): boolean =>
  [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

function jpegSize(b: Uint8Array): ImageSize | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i++;
      continue;
    }
    // EXIF can rotate it on screen: its stored size would be the wrong way round.
    if (marker === 0xe1 && ascii(b, i + 4, "Exif")) return null;
    const sof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (sof) return { height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
    i += 2 + ((b[i + 2]! << 8) | b[i + 3]!);
  }
  return null;
}

/** Pure: the size in a data URL's PNG, GIF, WebP or JPEG header; null when unknown. */
export function dataImageSize(src: string): ImageSize | null {
  const jpeg = src.startsWith("data:image/jpeg") || src.startsWith("data:image/jpg");
  const b = headBytes(src, jpeg ? JPEG_SCAN_BYTES : 32);
  if (!b || b.length < 30) return null;
  let size: ImageSize | null = null;
  if (b[0] === 0x89 && ascii(b, 1, "PNG") && ascii(b, 12, "IHDR")) {
    const u32 = (at: number) =>
      ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
    size = { width: u32(16), height: u32(20) };
  } else if (ascii(b, 0, "GIF8")) {
    size = { width: b[6]! | (b[7]! << 8), height: b[8]! | (b[9]! << 8) };
  } else if (ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP")) {
    if (ascii(b, 12, "VP8 "))
      size = {
        width: (b[26]! | (b[27]! << 8)) & 0x3fff,
        height: (b[28]! | (b[29]! << 8)) & 0x3fff,
      };
    else if (ascii(b, 12, "VP8L"))
      size = {
        width: 1 + (((b[22]! & 0x3f) << 8) | b[21]!),
        height: 1 + (((b[24]! & 0xf) << 10) | (b[23]! << 2) | ((b[22]! & 0xc0) >> 6)),
      };
    else if (ascii(b, 12, "VP8X"))
      size = {
        width: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)),
        height: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)),
      };
  } else if (b[0] === 0xff && b[1] === 0xd8) {
    size = jpegSize(b);
  }
  return size && size.width > 0 && size.height > 0 ? size : null;
}

/** Props that reserve a data image's box (`[data-sized]` in App.css); none when its size is unknown. */
export function reservedImageProps(src: string): { "data-sized"?: true; style?: CSSProperties } {
  const size = dataImageSize(src);
  if (!size) return {};
  return {
    "data-sized": true,
    style: { "--iw": size.width, "--ih": size.height } as CSSProperties,
  };
}
