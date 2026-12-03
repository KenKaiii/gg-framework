import { describe, expect, it } from "vitest";
import {
  UPDATE_PENDING_KEY,
  isOlderVersion,
  recordPendingUpdate,
  unappliedUpdate,
} from "./update-verify";

function memoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe("isOlderVersion", () => {
  it("compares each part as a number", () => {
    expect(isOlderVersion("0.128.0", "0.133.0")).toBe(true);
    expect(isOlderVersion("0.99.9", "0.100.0")).toBe(true);
    expect(isOlderVersion("0.133.0", "0.133.0")).toBe(false);
    expect(isOlderVersion("0.134.0", "0.133.0")).toBe(false);
  });
});

describe("unappliedUpdate", () => {
  it("reports an install that relaunched into the old version, on every read", () => {
    const storage = memoryStorage();
    recordPendingUpdate(storage, "0.133.0");
    expect(unappliedUpdate(storage, "0.128.0")).toBe("0.133.0");
    // Other windows, and the next launch, still see it.
    expect(unappliedUpdate(storage, "0.128.0")).toBe("0.133.0");
  });

  it("forgets the record once the update is running", () => {
    const storage = memoryStorage();
    recordPendingUpdate(storage, "0.133.0");
    expect(unappliedUpdate(storage, "0.133.0")).toBeNull();
    expect(storage.getItem(UPDATE_PENDING_KEY)).toBeNull();
    expect(unappliedUpdate(storage, "0.128.0")).toBeNull();
  });

  it("ignores a missing or unreadable record", () => {
    const storage = memoryStorage();
    expect(unappliedUpdate(storage, "0.128.0")).toBeNull();
    storage.setItem(UPDATE_PENDING_KEY, "{not json");
    expect(unappliedUpdate(storage, "0.128.0")).toBeNull();
    expect(storage.getItem(UPDATE_PENDING_KEY)).toBeNull();
    expect(unappliedUpdate(null, "0.128.0")).toBeNull();
  });
});
