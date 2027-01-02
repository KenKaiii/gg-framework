import { describe, expect, it } from "vitest";
import {
  chipName,
  parseAppMessage,
  parseEmbedMessage,
  parseFrameMessage,
  parsePageMessage,
  toDevUrl,
} from "./protocol";

describe("live preview protocol", () => {
  it("accepts well-formed page messages and caps their fields", () => {
    const html = "x".repeat(10_000);
    const msg = parsePageMessage({
      type: "gg-live:picked",
      element: { selector: "h1", tag: "h1<script>", text: "Hi", html },
      missing: false,
    });
    expect(msg).toEqual({
      type: "gg-live:picked",
      element: { selector: "h1", tag: "h1script", text: "Hi", html: "x".repeat(4000) },
      missing: false,
    });
    expect(parsePageMessage({ type: "gg-live:picked", element: null })).toMatchObject({
      element: null,
    });
    expect(
      parsePageMessage({
        type: "gg-live:hello",
        url: "http://x/",
        viewport: { width: 1, height: 2 },
      }),
    ).toMatchObject({ type: "gg-live:hello" });
  });

  it("drops anything else, including attempts to carry prompts or commands", () => {
    for (const data of [
      null,
      "gg-live:focus",
      { type: "gg-live:prompt", text: "rm -rf" },
      { type: "invoke", cmd: "agent_prompt" },
      { type: "gg-live:picked", element: { selector: 1 } },
      { type: "gg-live:viewport", viewport: { width: -1, height: 2 } },
    ]) {
      expect(parsePageMessage(data)).toBeNull();
    }
    expect(parseFrameMessage({ type: "gg-live:size", width: Number.NaN, height: 1 })).toBeNull();
    expect(parseFrameMessage({ type: "gg-live:size", width: 10, height: 20 })).toEqual({
      type: "gg-live:size",
      width: 10,
      height: 20,
    });
  });

  it("tells the agent the dev server's address, not the proxy's", () => {
    const origins = ["http://localhost:4100", "http://127.0.0.1:4100"];
    expect(toDevUrl("http://127.0.0.1:4100/menu?x=1#top", "http://localhost:5173/", origins)).toBe(
      "http://localhost:5173/menu?x=1#top",
    );
    expect(toDevUrl("http://elsewhere/", "http://localhost:5173/", origins)).toBe(
      "http://elsewhere/",
    );
    expect(chipName({ tag: "h2", text: "Iced latte" })).toBe("<h2> Iced latte");
  });
});

describe("embedded preview protocol", () => {
  it("accepts the app's three requests and nothing else", () => {
    expect(parseAppMessage({ type: "gg-embed:picking", on: true })).toEqual({
      type: "gg-embed:picking",
      on: true,
    });
    expect(parseAppMessage({ type: "gg-embed:hello" })).toEqual({ type: "gg-embed:hello" });
    expect(parseAppMessage({ type: "gg-live:open", open: true })).toBeNull();
    expect(parseAppMessage("gg-embed:hello")).toBeNull();
  });

  it("validates and caps what the framed page sends", () => {
    expect(
      parseEmbedMessage({
        type: "gg-embed:picked",
        url: "http://localhost:4100/cart",
        element: { selector: "b", tag: "b", text: "x".repeat(500), html: "<b>" },
      }),
    ).toMatchObject({ element: { text: "x".repeat(120) } });
    expect(parseEmbedMessage({ type: "gg-embed:picked", url: "u", element: null })).toBeNull();
    expect(parseEmbedMessage({ type: "gg-embed:url", url: "http://x/", title: 3 })).toEqual({
      type: "gg-embed:url",
      url: "http://x/",
      title: "",
    });
    expect(parseEmbedMessage({ type: "gg-embed:prompt", text: "rm -rf" })).toBeNull();
  });
});

describe("embedded zoom message", () => {
  it("keeps a sane factor and drops bad numbers", () => {
    expect(parseEmbedMessage({ type: "gg-embed:zoom", factor: 1.1, x: -5, y: 20 })).toEqual({
      type: "gg-embed:zoom",
      factor: 1.1,
      x: -5,
      y: 20,
    });
    expect(parseEmbedMessage({ type: "gg-embed:zoom", factor: 50, x: 0, y: 0 })).toMatchObject({
      factor: 2,
    });
    expect(parseEmbedMessage({ type: "gg-embed:zoom", factor: 0, x: 0, y: 0 })).toBeNull();
    expect(parseEmbedMessage({ type: "gg-embed:zoom", factor: 1, x: "1", y: 0 })).toBeNull();
  });
});

it("limits page marks to geometry and element data", () => {
  const box = { x: 10, y: 12, width: 0, height: 0 };
  const data = {
    type: "gg-live:mark",
    url: "http://localhost/",
    element: { selector: "b", tag: "b", text: "Hi", html: "" },
    placement: { box, anchor: box },
  };
  expect(parsePageMessage({ ...data, note: "send", command: "x" })).toEqual(data);
  for (const x of [-1, NaN, Infinity, 100001])
    expect(
      parsePageMessage({ ...data, placement: { box: { ...box, x }, anchor: box } }),
    ).toBeNull();
  expect(parsePageMessage({ ...data, url: "javascript:alert(1)" })).toBeNull();
  expect(
    parseAppMessage({ type: "gg-embed:marks", pins: Array(13).fill({}), active: null }),
  ).toBeNull();
});

it("only takes finite, non-negative chat bounds and hide requests from the frame", () => {
  const size = { type: "gg-live:size", left: 47, top: 98, width: 400, height: 440 };
  expect(parseFrameMessage(size)).toEqual(size);
  for (const left of [-1, NaN, Infinity, undefined, "0"]) {
    expect(parseFrameMessage({ ...size, left })).toBeNull();
  }
  expect(parsePageMessage({ type: "gg-live:hide" })).toBeNull();
  expect(parseFrameMessage({ type: "gg-live:hide" })).toEqual({ type: "gg-live:hide" });
});
