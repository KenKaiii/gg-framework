// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileIcon, fileIconKey, loadFileIcons } from "./FileIcon";
import * as data from "./file-icons-data";
import css from "./FileIcon.css?raw";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("fileIconKey", () => {
  it.each([
    ["package.json", "node"],
    ["README.md", "markdown"],
    ["Dockerfile", "docker"],
    ["src/App.tsx", "react-ts"],
    ["a.ts", "ts"],
    ["types.d.ts", "ts-types"],
    ["Button.test.tsx", "react-test"],
    ["MAIN.RS", "rust"],
    ["styles.less", "brackets-sky"],
    ["clip.mp4", "video"],
    ["notes.zzz", "document"],
    ["Makefile.unknown-thing", "document"],
    ["constructor", "document"],
  ])("%s → %s", (name, key) => expect(fileIconKey(name, false, data)).toBe(key));

  it("maps folders by name, falling back to the plain folder", () => {
    expect(fileIconKey("src", true, data)).toBe("folder-orange-code");
    expect(fileIconKey("/Users/me/project/src/", true, data)).toBe("folder-orange-code");
    expect(fileIconKey("C:\\work\\src", true, data)).toBe("folder-orange-code");
    expect(fileIconKey("my-stuff", true, data)).toBe("folder");
    expect(fileIconKey("toString", true, data)).toBe("folder");
  });
});

describe("file-icons-data", () => {
  const icons = Object.entries(data.ICONS);

  it("has an icon for every mapping and both defaults", () => {
    const keys = [
      data.FILE,
      data.FOLDER,
      ...Object.values(data.EXTENSIONS),
      ...Object.values(data.NAMES),
      ...Object.values(data.FOLDERS),
    ];
    expect(keys.filter((k) => !(k in data.ICONS))).toEqual([]);
  });

  it("defines every colour token it uses in FileIcon.css", () => {
    const defined = new Set([...css.matchAll(/(--fi-[\w-]+):/g)].map((m) => m[1]));
    const used = new Set(
      icons.flatMap(([, b]) => [...b.matchAll(/var\((--fi-[\w-]+)\)/g)].map((m) => m[1])),
    );
    expect(used.size).toBeGreaterThan(10);
    expect([...used].filter((t) => !defined.has(t))).toEqual([]);
  });

  it("is inert markup with namespaced ids and no page-wide styles", () => {
    for (const [key, body] of icons) {
      expect(body, key).not.toMatch(/<(script|style|foreignObject)\b|\son\w+=|\sclass=/i);
      for (const [, id] of body.matchAll(/\sid="([^"]+)"/g)) expect(id, key).toMatch(/^fiid-\d+$/);
    }
  });
});

describe("FileIcon", () => {
  it("holds a same-size empty box until the set loads, then draws the type icon", async () => {
    const { container } = render(<FileIcon name="src/index.ts" size={16} />);
    const svg = container.querySelector("svg.file-icon");
    expect(svg?.getAttribute("width")).toBe("16");
    expect(svg?.getAttribute("height")).toBe("16");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.hasAttribute("data-file-icon")).toBe(false);
    expect(svg?.childElementCount).toBe(0);
    await waitFor(() => expect(svg?.getAttribute("data-file-icon")).toBe("ts"));
    expect(svg?.getAttribute("width")).toBe("16");
    expect(svg?.querySelector("path")?.getAttribute("fill")).toBe("var(--fi-blue-600)");
  });

  it("uses an icon's own viewBox and folder icons", async () => {
    await loadFileIcons();
    const { container } = render(
      <>
        <FileIcon name="main.rs" />
        <FileIcon name="src" dir />
      </>,
    );
    const [rs, folder] = container.querySelectorAll("svg.file-icon");
    expect(rs?.getAttribute("viewBox")).toBe(data.VIEWBOXES.rust);
    expect(folder?.getAttribute("data-file-icon")).toBe("folder-orange-code");
    expect(folder?.getAttribute("viewBox")).toBe("0 0 24 24");
  });

  it("applies SVG paint without inline styles in the parsed markup, including on reuse", async () => {
    await loadFileIcons();
    const parsed = vi.spyOn(Element.prototype, "innerHTML", "set");
    const { container, rerender } = render(<FileIcon name="docker-compose.yml" />);
    const paint = () => container.querySelector<SVGPathElement>("path[style]")?.style.fill;
    expect(paint()).toBe("var(--fi-pink-400)");
    rerender(<FileIcon name="docker-healthcheck" />);
    expect(paint()).toBe("var(--fi-green-500)");
    expect(parsed).not.toHaveBeenCalledWith(expect.stringMatching(/\sstyle=/));
  });

  it("gives each drawing of an icon its own gradient and mask ids", async () => {
    await loadFileIcons();
    const { container } = render(
      <>
        <FileIcon name="a.csv" />
        <FileIcon name="b.csv" />
      </>,
    );
    const ids = [...container.querySelectorAll("[id]")].map((el) => el.id);
    expect(ids.length).toBeGreaterThan(1);
    expect(new Set(ids).size).toBe(ids.length);
    for (const el of container.querySelectorAll("[mask]")) {
      const ref = /url\(#([^)]+)\)/.exec(el.getAttribute("mask") ?? "")?.[1];
      expect(ids).toContain(ref);
    }
  });
});
