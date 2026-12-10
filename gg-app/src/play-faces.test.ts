import { describe, expect, it } from "vitest";
import type { PlayChannelState, PlayCritter } from "./agent";
import { dotLookFor, freeLookFor, lookKey } from "./CritterMark";
import { coderCritter } from "./play-faces";

function channel(id: string, critter: PlayCritter, folders: string[]): PlayChannelState {
  return {
    id,
    name: id,
    lead: { name: id, critter },
    folders,
    about: {},
    coders: [],
    watch: { ci: true, pr: true },
    projectWatch: {},
    allowSteps: [],
    createdAt: "2026-12-07T00:00:00.000Z",
    dir: `/home/.gg/play/channels/${id}`,
    status: "idle",
    reading: [],
  };
}

const sky: PlayCritter = { body: "diamond", ears: "antenna", eyes: "close", tint: "sky" };

describe("coderCritter", () => {
  it("never wears another channel's captain's look (regression)", () => {
    // The other captain is exactly the face this coder's project would draw.
    const twin = dotLookFor("/work/app", sky.tint);
    const channels = [channel("mine", sky, ["/work/app"]), channel("clients", twin, [])];
    const face = coderCritter(channels, channels[0], "/work/app");
    expect(lookKey(face)).not.toBe(lookKey(twin));
    expect(lookKey(face)).not.toBe(lookKey(sky));
    // Still never in its own captain's colour family.
    expect(["sky", "steel", "peri"]).not.toContain(face.tint);
  });

  it("gives every coder and captain in Play its own look", () => {
    const folders = Array.from({ length: 80 }, (_, i) => `/work/p${i}`);
    const channels = [
      channel("a", sky, folders.slice(0, 40)),
      channel("b", { ...sky, tint: "rose" }, folders.slice(40)),
    ];
    const looks = [
      ...channels.map((c) => lookKey(c.lead.critter)),
      ...channels.flatMap((c) => c.folders.map((f) => lookKey(coderCritter(channels, c, f)))),
    ];
    expect(new Set(looks).size).toBe(looks.length);
  });

  it("keeps a face that clashes with no one, and holds it across calls", () => {
    const channels = [channel("a", sky, ["/work/site"])];
    const face = coderCritter(channels, channels[0], "/work/site");
    expect(face).toEqual(dotLookFor("/work/site", "sky"));
    expect(coderCritter(channels, channels[0], "/work/site")).toBe(face);
  });

  it("allows a twin only once every look is taken", () => {
    const first = dotLookFor("/x", "sky");
    expect(freeLookFor("/x", "sky", new Set([lookKey(first)]))).not.toEqual(first);
  });
});
