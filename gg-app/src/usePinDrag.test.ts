import { describe, expect, it } from "vitest";
import { landingSlot } from "./usePinDrag";

// a (30px), b (330px: a project with its sessions listed), c, d (30px each).
const slots = [30, 330, 30, 30];
const tops = [0, 30, 360, 390];

describe("landingSlot", () => {
  it("passes a tall project after a short drag, not at its middle", () => {
    expect(landingSlot(tops, slots, 0, 10)).toBe(0);
    expect(landingSlot(tops, slots, 0, 20)).toBe(1);
    expect(landingSlot(tops, slots, 1, 20)).toBe(2);
    expect(landingSlot(tops, slots, 2, -20)).toBe(1);
  });

  it("keeps going past several items, both ways", () => {
    expect(landingSlot(tops, slots, 0, 400)).toBe(3);
    expect(landingSlot(tops, slots, 3, -390)).toBe(0);
    expect(landingSlot(tops, slots, 2, 0)).toBe(2);
  });
});
