import { describe, expect, it } from "vitest";
import { markPhoneAppSeen, phoneAppSeen } from "./phone-app";

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  } as Storage;
}

describe("phone app key", () => {
  it("is new until opened once", () => {
    const s = memory();
    expect(phoneAppSeen(s)).toBe(false);
    markPhoneAppSeen(s);
    expect(phoneAppSeen(s)).toBe(true);
  });

  it("reads as new when storage throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
    };
    expect(phoneAppSeen(broken)).toBe(false);
  });
});
