import { describe, expect, it } from "vitest";
import {
  DARK_TOKENS,
  LIGHT_TOKENS,
  installerImages,
  studioPalette,
} from "../installer/studio-art.mjs";

describe("installer art", () => {
  it("reads every palette token it draws with from App.css", () => {
    const p = studioPalette();
    expect(Object.keys(p.dark).sort()).toEqual([...DARK_TOKENS].sort());
    expect(Object.keys(p.light).sort()).toEqual([...LIGHT_TOKENS].sort());
    expect(p.dark.glass).not.toBe(p.light["surface-3"]);
  });

  it("fails loudly when a token is missing", () => {
    expect(() => studioPalette(":root { --glass: #000; }")).toThrow(/--surface-3/);
  });

  it("uses Home's Yaa sprite sheet and the full-bleed app icon", () => {
    const { wave, face } = installerImages();
    expect(wave).toMatch(/^data:image\/webp;base64,UklGR/);
    expect(face).toMatch(/^data:image\/png;base64,iVBOR/);
  });
});
