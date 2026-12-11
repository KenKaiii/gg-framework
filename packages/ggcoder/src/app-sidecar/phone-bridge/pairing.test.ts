import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pairingDerivations, fromB64url, toB64url, newX25519, tokenHash } from "./crypto.js";
import { PAIRING_TTL_MS, PhoneRegistry, validRelayUrl } from "./pairing.js";

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-phone-"));
  file = path.join(dir, "phone.json");
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const decode = (url: string) =>
  JSON.parse(Buffer.from(new URL(url).searchParams.get("d")!, "base64url").toString("utf8"));

describe("PhoneRegistry", () => {
  it("writes nothing until set up, then keeps its keys privately across loads", async () => {
    const a = await PhoneRegistry.load(file);
    await expect(fs.stat(file)).rejects.toThrow();
    await a.setRelay("wss://relay.example.com");
    if (process.platform !== "win32") expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    const b = await PhoneRegistry.load(file);
    expect(b.room).toBe(a.room);
    expect(toB64url(b.hostKey.pub)).toBe(toB64url(a.hostKey.pub));
  });

  it("needs a relay before pairing, and only accepts wss:// off the local network", async () => {
    const reg = await PhoneRegistry.load(file);
    expect(() => reg.startPairing("Mac", 0)).toThrow(/relay/);
    await expect(reg.setRelay("ws://relay.example.com")).rejects.toThrow();
    expect(validRelayUrl("wss://relay.example.com/")).toBe("wss://relay.example.com");
    expect(validRelayUrl("ws://127.0.0.1:8787")).toBe("ws://127.0.0.1:8787");
    expect(validRelayUrl("ws://192.168.1.4:8787")).toBe("ws://192.168.1.4:8787");
    expect(validRelayUrl("https://relay.example.com")).toBeNull();
    expect(validRelayUrl("wss://u:p@relay.example.com")).toBeNull();
  });

  it("a pairing code works once, before it expires", async () => {
    const reg = await PhoneRegistry.load(file);
    await reg.setRelay("wss://relay.example.com");
    const { url, expiresAt } = reg.startPairing("Ken's Mac", 1000);
    expect(expiresAt).toBe(1000 + PAIRING_TTL_MS);
    const payload = decode(url);
    expect(payload).toMatchObject({
      v: 1,
      relay: "wss://relay.example.com",
      room: reg.room,
      name: "Ken's Mac",
    });
    const { proof, relayToken } = pairingDerivations(fromB64url(payload.secret, 32)!);
    expect(reg.grants(1000)).toEqual([{ hash: tokenHash(relayToken), expiresAt }]);
    expect(reg.claimPairing(toB64url(new Uint8Array(32)), 1000)).toBe("bad_proof");
    expect(reg.claimPairing(proof, 1000)).toBe("ok");
    expect(reg.claimPairing(proof, 1000)).toBe("expired");
    expect(reg.grants(1000)).toEqual([]);
  });

  it("an expired code is refused and no longer granted", async () => {
    const reg = await PhoneRegistry.load(file);
    await reg.setRelay("wss://relay.example.com");
    const { url } = reg.startPairing("Mac", 0);
    const { proof } = pairingDerivations(fromB64url(decode(url).secret, 32)!);
    expect(reg.grants(PAIRING_TTL_MS)).toEqual([]);
    expect(reg.claimPairing(proof, PAIRING_TTL_MS)).toBe("expired");
  });

  it("paired phones persist by token hash only, and unpairing drops their grant", async () => {
    const reg = await PhoneRegistry.load(file);
    const pub = toB64url(newX25519().pub);
    const { record, token } = await reg.addPhone(
      { pub, name: "  iPhone\u0007 ", platform: "ios" },
      5,
    );
    expect(record.name).toBe("iPhone");
    const saved = await fs.readFile(file, "utf8");
    expect(saved).not.toContain(token);
    const again = await PhoneRegistry.load(file);
    expect(again.findByPub(pub)?.id).toBe(record.id);
    expect(again.grants(5)).toEqual([{ hash: tokenHash(token) }]);
    expect(await again.unpair(record.id)).toMatchObject({ id: record.id });
    expect(again.grants(5)).toEqual([]);
    expect((await PhoneRegistry.load(file)).phones()).toEqual([]);
  });

  it("sets a corrupt file aside instead of overwriting it silently", async () => {
    await fs.writeFile(file, "{not json");
    const reg = await PhoneRegistry.load(file);
    expect(reg.phones()).toEqual([]);
    const names = await fs.readdir(dir);
    expect(names.some((n) => n.startsWith("phone.json.corrupt-"))).toBe(true);
  });

  it("uses the default relay until one is set, without saving it", async () => {
    const file = path.join(dir, "default.json");
    const reg = await PhoneRegistry.load(file, { defaultRelay: "wss://gg.example.com" });
    expect(reg.relay).toBe("wss://gg.example.com");
    expect(reg.startPairing("Mac", 0).payload.relay).toBe("wss://gg.example.com");
    await reg.setRelay("wss://mine.example.com");
    expect((await PhoneRegistry.load(file, { defaultRelay: "wss://gg.example.com" })).relay).toBe(
      "wss://mine.example.com",
    );
    expect((await PhoneRegistry.load(path.join(dir, "none.json"))).relay).toBeNull();
  });

  // Regression: a second GG Coder on the same computer kept its own copy, so it never saw a phone
  // the first one paired, and its next save wiped that phone from the file.
  it("two copies on one file see each other's phones and never save over them", async () => {
    const a = await PhoneRegistry.load(file);
    await a.setRelay("wss://relay.example.com");
    const first = await a.addPhone(
      { pub: toB64url(newX25519().pub), name: "One", platform: "ios" },
      0,
    );
    const b = await PhoneRegistry.load(file);
    const second = await a.addPhone(
      { pub: toB64url(newX25519().pub), name: "Two", platform: "ios" },
      1,
    );
    const hashes = (r: PhoneRegistry) => r.grants(2).map((g) => g.hash);
    expect(hashes(b)).not.toContain(tokenHash(second.token));

    // Its own pairing code survives the read.
    b.startPairing("Mac", 2);
    expect(await b.refresh()).toBe(true);
    expect(hashes(b)).toContain(tokenHash(second.token));
    expect(b.pendingPairing(3)).not.toBeNull();
    expect(await b.refresh()).toBe(false);

    // A save from the stale copy keeps what the other wrote since.
    const c = await PhoneRegistry.load(file);
    const third = await a.addPhone(
      { pub: toB64url(newX25519().pub), name: "Three", platform: "ios" },
      3,
    );
    await c.touch(first.record.id, 10 * 60_000);
    await c.unpair(second.record.id);
    const names = (await PhoneRegistry.load(file)).phones().map((p) => p.name);
    expect(names).toEqual(["One", "Three"]);
    expect(third.record.name).toBe("Three");
  });
});

describe("push settings", () => {
  it("keeps a phone's push key and prefs across loads, and drops them on null", async () => {
    const reg = await PhoneRegistry.load(file);
    await reg.setRelay("wss://relay.example.com");
    const { record } = await reg.addPhone(
      { pub: toB64url(newX25519().pub), name: "iPhone", platform: "ios" },
      1,
    );
    const push = {
      key: toB64url(new Uint8Array(32).fill(1)),
      prefs: { enabled: true, done: false, ask: true, sound: true },
    };
    expect(await reg.setPush(record.id, push)).toBe(true);
    expect((await PhoneRegistry.load(file)).phones()[0]!.push).toEqual(push);
    expect(await reg.setPush(record.id, { ...push, key: "bad" })).toBe(false);
    expect(await reg.setPush("nobody", push)).toBe(false);
    await reg.setPush(record.id, null);
    expect((await PhoneRegistry.load(file)).phones()[0]!.push).toBeUndefined();
  });

  // Regression: setPush saved its stale copy, bringing back a phone the other GG Coder unpaired.
  it("never brings back a phone the other GG Coder unpaired", async () => {
    const a = await PhoneRegistry.load(file);
    await a.setRelay("wss://relay.example.com");
    const { record } = await a.addPhone(
      { pub: toB64url(newX25519().pub), name: "iPhone", platform: "ios" },
      1,
    );
    const b = await PhoneRegistry.load(file);
    await b.unpair(record.id);
    const push = {
      key: toB64url(new Uint8Array(32).fill(1)),
      prefs: { enabled: true, done: true, ask: true, sound: false },
    };
    expect(await a.setPush(record.id, push)).toBe(false);
    expect((await PhoneRegistry.load(file)).phones()).toEqual([]);
  });
});
