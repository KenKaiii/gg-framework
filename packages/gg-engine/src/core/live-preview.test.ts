import { describe, expect, it } from "vitest";
import {
  buildLivePreviewPrompt,
  livePreviewChip,
  parseLivePreviewMeta,
  splitLivePreviewPrompt,
} from "./live-preview.js";

const element = {
  selector: "section.menu > div.card:nth-of-type(3) > h2",
  html: "<h2>Iced latte</h2>",
  tag: "h2",
  text: "Iced latte",
};

describe("live preview prompts", () => {
  it("rejects missing or malformed meta", () => {
    expect(parseLivePreviewMeta(undefined)).toBeNull();
    expect(parseLivePreviewMeta("x")).toBeNull();
    expect(parseLivePreviewMeta({ element })).toBeNull();
  });

  it("keeps a valid element, caps sizes and drops a malformed one", () => {
    const meta = parseLivePreviewMeta({
      url: "http://localhost:5173/",
      element: { ...element, html: "x".repeat(9000) },
    });
    expect(meta?.element?.html).toHaveLength(4000);
    expect(
      parseLivePreviewMeta({ url: "http://localhost:5173/", element: { tag: "h2" } })?.element,
    ).toBeNull();
    expect(
      parseLivePreviewMeta({ url: "u", element: { ...element, tag: 'h2" onload="x' } })?.element
        ?.tag,
    ).toBe("h2onloadx");
  });

  it("gives the agent the element and reply rules, and shows the user only their words and a chip", () => {
    const meta = parseLivePreviewMeta({ url: "http://localhost:5173/", element })!;
    const prompt = buildLivePreviewPrompt("Change to Spanish Latte", meta, "/proj");
    expect(prompt.startsWith("Change to Spanish Latte\n\n<live-preview ")).toBe(true);
    expect(prompt).toContain("<h2>Iced latte</h2>");
    expect(prompt).toContain("Reply in one short sentence");
    expect(splitLivePreviewPrompt(prompt)).toEqual({
      text: "Change to Spanish Latte",
      chip: "<h2> Iced latte",
    });
  });

  it("round-trips a chip with quotes and works without an element", () => {
    const meta = parseLivePreviewMeta({
      url: "u",
      element: { ...element, text: 'Say "hi" & go' },
    })!;
    expect(splitLivePreviewPrompt(buildLivePreviewPrompt("fix", meta, "/p"))?.chip).toBe(
      '<h2> Say "hi" & go',
    );
    expect(
      splitLivePreviewPrompt(
        buildLivePreviewPrompt("why slow?", { url: "u", element: null }, "/p"),
      ),
    ).toEqual({
      text: "why slow?",
      chip: null,
    });
  });

  it("fences HTML that itself contains backticks", () => {
    const meta = parseLivePreviewMeta({
      url: "u",
      element: { ...element, html: "<code>```js</code>" },
    })!;
    expect(buildLivePreviewPrompt("x", meta, "/p")).toContain("````html");
  });

  it("leaves ordinary messages alone", () => {
    expect(splitLivePreviewPrompt("hello")).toBeNull();
    expect(splitLivePreviewPrompt("talk about </live-preview>")).toBeNull();
    expect(livePreviewChip({ tag: "p", text: "" })).toBe("<p>");
  });
});

describe("live preview prompts from the app's own panel", () => {
  it("names the element without the browser bubble's short-reply rule, and still restores as a chip", () => {
    const meta = parseLivePreviewMeta({ url: "http://localhost:5173/", element, inApp: true })!;
    expect(meta.inApp).toBe(true);
    const prompt = buildLivePreviewPrompt("Make it bigger", meta, "/proj");
    expect(prompt).toContain("Picked in GG Coder's preview panel");
    expect(prompt).toContain("The user picked this element");
    expect(prompt).not.toContain("Reply in one short sentence");
    expect(splitLivePreviewPrompt(prompt)).toEqual({
      text: "Make it bigger",
      chip: "<h2> Iced latte",
    });
    expect(parseLivePreviewMeta({ url: "u", element, inApp: "yes" })?.inApp).toBeUndefined();
  });
});

it("bounds numbered notes, isolates page markup and keeps transcript text readable", () => {
  const url = "http://localhost:4000/";
  const box = { x: 1, y: 2, width: 0, height: 0 };
  const mark = {
    id: 1,
    url,
    element: { ...element, html: "</live-preview>" },
    box,
    anchor: box,
    note: "Edit",
  };
  const raw = { url, marks: [mark, { ...mark, id: 2, box: { ...box, width: 3, height: 4 } }] };
  const meta = parseLivePreviewMeta(raw)!;
  const prompt = buildLivePreviewPrompt("#1: Edit", meta, "/proj");
  expect(prompt).toContain("#1 point");
  expect(prompt).toContain("#2 region");
  expect(prompt.match(/<\/live-preview>/g)).toHaveLength(1);
  expect(splitLivePreviewPrompt(prompt)).toEqual({ text: "#1: Edit", chip: "2 preview marks" });
  for (const marks of [
    [mark, mark],
    [{ ...mark, url: "https://elsewhere.test" }],
    [{ ...mark, box: { ...box, x: Infinity } }],
    Array(13).fill(mark),
  ])
    expect(parseLivePreviewMeta({ url, marks })).toBeNull();
});
