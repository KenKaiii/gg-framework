import { afterEach, describe, expect, it, vi } from "vitest";
import { isAppReady, markAppReady, onAppReady, resetAppReadyForTests } from "./boot";

afterEach(() => resetAppReadyForTests());

describe("boot readiness", () => {
  it("tells each waiting listener once, however often ready is marked", () => {
    const cb = vi.fn();
    onAppReady(cb);
    expect(isAppReady()).toBe(false);
    markAppReady();
    markAppReady();
    expect(isAppReady()).toBe(true);
    expect(cb).toHaveBeenCalledOnce();
  });

  it("doesn't call a listener that unsubscribed", () => {
    const cb = vi.fn();
    onAppReady(cb)();
    markAppReady();
    expect(cb).not.toHaveBeenCalled();
  });

  it("calls a late listener soon after, unless it unsubscribes first", async () => {
    markAppReady();
    const late = vi.fn();
    const gone = vi.fn();
    onAppReady(late);
    onAppReady(gone)();
    await Promise.resolve();
    expect(late).toHaveBeenCalledOnce();
    expect(gone).not.toHaveBeenCalled();
  });
});
