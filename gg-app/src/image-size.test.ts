import { describe, expect, it } from "vitest";
import { dataImageSize, reservedImageProps } from "./image-size";

const url = (type: string, bytes: number[]): string =>
  `data:image/${type};base64,${btoa(String.fromCharCode(...bytes, ...new Array(64).fill(0)))}`;
const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));

describe("dataImageSize", () => {
  it("reads a PNG's size from its header", () => {
    const png = [
      0x89,
      ...ascii("PNG\r\n\x1a\n"),
      ...be32(13),
      ...ascii("IHDR"),
      ...be32(480),
      ...be32(300),
    ];
    expect(dataImageSize(url("png", png))).toEqual({ width: 480, height: 300 });
  });
  it("reads a GIF's", () => {
    expect(dataImageSize(url("gif", [...ascii("GIF89a"), 0x40, 0x01, 0xf0, 0x00]))).toEqual({
      width: 320,
      height: 240,
    });
  });
  it("reads a JPEG's from its frame header, past other segments", () => {
    const jpeg = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x01, 0x2c, 0x01, 0xe0];
    expect(dataImageSize(url("jpeg", jpeg))).toEqual({ width: 480, height: 300 });
  });
  it("leaves an EXIF JPEG unsized: it may show rotated", () => {
    const jpeg = [
      0xff,
      0xd8,
      0xff,
      0xe1,
      0,
      8,
      ...ascii("Exif"),
      0,
      0,
      0xff,
      0xc0,
      0,
      17,
      8,
      1,
      44,
      1,
      224,
    ];
    expect(dataImageSize(url("jpeg", jpeg))).toBeNull();
  });
  it("reads a lossy WebP's", () => {
    const webp = [
      ...ascii("RIFF"),
      0,
      0,
      0,
      0,
      ...ascii("WEBPVP8 "),
      ...new Array(10).fill(0),
      0xe0,
      0x01,
      0x2c,
      0x01,
    ];
    expect(dataImageSize(url("webp", webp))).toEqual({ width: 480, height: 300 });
  });
  it("knows nothing of URLs, files or garbage", () => {
    expect(dataImageSize("https://example.com/a.png")).toBeNull();
    expect(dataImageSize("data:image/png;base64,!!!")).toBeNull();
    expect(reservedImageProps("asset://a.png")).toEqual({});
  });
});
