// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { modelFavorites, toggleModelFavorite } from "./model-favorites";

describe("model favourites", () => {
  it("stars and unstars a model, and keeps it in storage", () => {
    toggleModelFavorite("claude-opus-5-5");
    expect(modelFavorites()).toEqual(["claude-opus-5-5"]);
    expect(JSON.parse(localStorage.getItem("gg.model-favorites") ?? "[]")).toEqual([
      "claude-opus-5-5",
    ]);
    toggleModelFavorite("claude-opus-5-5");
    expect(modelFavorites()).toEqual([]);
  });
});
