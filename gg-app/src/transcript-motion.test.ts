// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createEntranceLifetime,
  enterTranscriptRow,
  dissolveInAbove,
  dissolveInVisible,
  revealWhenSettled,
  teleport,
} from "./transcript-motion";

interface FakeAnimation {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  onfinish: (() => void) | null;
  cancel: ReturnType<typeof vi.fn>;
}

function stubAnimate(el: Element): FakeAnimation[] {
  const made: FakeAnimation[] = [];
  el.animate = vi.fn((keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
    const anim: FakeAnimation = { keyframes, options, onfinish: null, cancel: vi.fn() };
    made.push(anim);
    return anim as unknown as Animation;
  }) as unknown as Element["animate"];
  return made;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("entrance lifetime", () => {
  it("consumes before playback and never replays cancelled or paged rows", () => {
    const lifetime = createEntranceLifetime(10);
    expect(lifetime.consume(9)).toBe(false);
    expect(lifetime.consume(10)).toBe(true);
    expect(lifetime.consume(10)).toBe(false);
    lifetime.settle(14); // messages committed while chat is hidden
    expect(lifetime.consume(12)).toBe(false);
    expect(lifetime.consume(14)).toBe(false);
    expect(lifetime.consume(15)).toBe(true);
    expect(createEntranceLifetime(100).consume(100)).toBe(true);
  });

  it("uses opacity alone and cancels on deactivation", () => {
    const row = document.createElement("div");
    const animations = stubAnimate(row);
    const cancel = enterTranscriptRow(row);
    expect(animations[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    cancel();
    expect(animations[0]?.cancel).toHaveBeenCalledOnce();
  });
});

describe("teleport", () => {
  it("lands only once the transcript has dissolved out, then dissolves back in", () => {
    const scroller = document.createElement("div");
    const anims = stubAnimate(scroller);
    const land = vi.fn();

    teleport(scroller, land);
    expect(land).not.toHaveBeenCalled();
    expect(anims).toHaveLength(1);

    anims[0]?.onfinish?.();
    expect(land).toHaveBeenCalledTimes(1);
    expect(anims).toHaveLength(2);
    expect(anims[1]?.keyframes[1]).toMatchObject({ opacity: 1 });
  });

  it("never holds a frame, so finished animations leave the timeline", () => {
    const scroller = document.createElement("div");
    const anims = stubAnimate(scroller);
    teleport(scroller, vi.fn());
    anims[0]?.onfinish?.();
    for (const anim of anims) expect(anim.options.fill).toBeUndefined();
  });

  it("cancels without landing when a newer jump takes over", () => {
    const scroller = document.createElement("div");
    const anims = stubAnimate(scroller);
    const land = vi.fn();
    const cancel = teleport(scroller, land);
    cancel();
    expect(anims[0]?.cancel).toHaveBeenCalled();
    expect(land).not.toHaveBeenCalled();
  });

  it("just lands under reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }) as MediaQueryList);
    const scroller = document.createElement("div");
    const anims = stubAnimate(scroller);
    const land = vi.fn();
    teleport(scroller, land);
    expect(land).toHaveBeenCalledTimes(1);
    expect(anims).toHaveLength(0);
  });
});

describe("dissolveInAbove", () => {
  it("animates only the rows mounted above the previous first row", () => {
    const scroller = document.createElement("div");
    const older = [document.createElement("div"), document.createElement("div")];
    const previousFirst = document.createElement("div");
    scroller.append(...older, previousFirst);
    document.body.appendChild(scroller);
    const olderAnims = older.map(stubAnimate);
    const firstAnims = stubAnimate(previousFirst);

    dissolveInAbove(scroller, previousFirst);

    for (const anims of olderAnims) {
      expect(anims).toHaveLength(1);
      expect(anims[0]?.options.fill).toBeUndefined();
    }
    expect(firstAnims).toHaveLength(0);
  });
});

describe("dissolveInVisible", () => {
  function box(top: number, height: number): DOMRect {
    return {
      top,
      bottom: top + height,
      left: 0,
      right: 0,
      width: 0,
      height,
      x: 0,
      y: top,
    } as DOMRect;
  }

  it("blur-fades in only the restored rows that are on screen, holding nothing", () => {
    const scroller = document.createElement("div");
    const above = document.createElement("div");
    const visible = [document.createElement("div"), document.createElement("div")];
    const below = document.createElement("div");
    scroller.append(above, ...visible, below);
    document.body.appendChild(scroller);
    const scrollerAnims = stubAnimate(scroller);
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(box(100, 400));
    vi.spyOn(above, "getBoundingClientRect").mockReturnValue(box(-200, 80));
    vi.spyOn(visible[0] as HTMLElement, "getBoundingClientRect").mockReturnValue(box(120, 80));
    vi.spyOn(visible[1] as HTMLElement, "getBoundingClientRect").mockReturnValue(box(420, 160));
    vi.spyOn(below, "getBoundingClientRect").mockReturnValue(box(700, 80));
    const [aboveAnims, firstAnims, secondAnims, belowAnims] = [above, ...visible, below].map(
      stubAnimate,
    );

    dissolveInVisible(scroller);

    // The rows dissolve, never the scroller itself (that would blur the frame).
    expect(scrollerAnims).toHaveLength(0);
    expect(aboveAnims).toHaveLength(0);
    expect(belowAnims).toHaveLength(0);
    for (const anims of [firstAnims, secondAnims]) {
      expect(anims).toHaveLength(1);
      expect(anims?.[0]?.keyframes[0]).toMatchObject({ opacity: 0, filter: "blur(8px)" });
      expect(anims?.[0]?.options.fill).toBeUndefined();
    }
  });
});

describe("revealWhenSettled", () => {
  function restored(): { scroller: HTMLElement; held: FakeAnimation[]; rows: FakeAnimation[] } {
    const scroller = document.createElement("div");
    const row = document.createElement("div");
    scroller.append(row);
    document.body.appendChild(scroller);
    return { scroller, held: stubAnimate(scroller), rows: stubAnimate(row) };
  }

  it("dissolves restored history in once its rows stop moving, not before", async () => {
    vi.useFakeTimers();
    try {
      const { scroller, held, rows } = restored();
      let height = 4921;
      vi.spyOn(scroller, "scrollHeight", "get").mockImplementation(() => height);
      let olderRowsMounting = true;
      const settle = vi.fn();
      revealWhenSettled(scroller, settle, { busy: () => olderRowsMounting });
      await vi.advanceTimersByTimeAsync(0);

      // Hidden from the first frame, by opacity alone (no blurred scroller edge).
      expect(held).toHaveLength(1);
      expect(held[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 0 }]);
      await vi.advanceTimersByTimeAsync(100);
      expect(rows).toHaveLength(0);

      // The older rows land and grow the chat: still hidden while it re-pins.
      olderRowsMounting = false;
      height = 9217;
      await vi.advanceTimersByTimeAsync(16);
      expect(rows).toHaveLength(0);

      // Two still frames later it shows, settled, well before the cap.
      await vi.advanceTimersByTimeAsync(80);
      expect(settle).toHaveBeenCalled();
      expect(held[0]?.cancel).toHaveBeenCalled();
      expect(rows).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(rows).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still shows the chat at the cap when it never settles", async () => {
    vi.useFakeTimers();
    try {
      const { scroller, rows } = restored();
      revealWhenSettled(scroller, vi.fn(), { busy: () => true, capMs: 400 });
      await vi.advanceTimersByTimeAsync(399);
      expect(rows).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(rows).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the chat as it is, without a reveal, when cancelled mid-settle", async () => {
    vi.useFakeTimers();
    try {
      const { scroller, held, rows } = restored();
      const cancel = revealWhenSettled(scroller, vi.fn());
      cancel();
      expect(held[0]?.cancel).toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(rows).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
