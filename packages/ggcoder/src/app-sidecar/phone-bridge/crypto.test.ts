import { describe, expect, it } from "vitest";
import { webcrypto } from "node:crypto";
import vectors from "./vectors.json" with { type: "json" };
import {
  ed25519FromSecret,
  fromB64url,
  hostOpenKey,
  hostSessionKeys,
  hex,
  newX25519,
  openBox,
  pairingDerivations,
  phoneOpenKey,
  phoneSessionKeys,
  roomId,
  seal,
  signChallenge,
  tokenHash,
  x25519FromSecret,
} from "./crypto.js";

const bytes = (h: string) => new Uint8Array(Buffer.from(h, "hex"));

describe("phone crypto", () => {
  it("both sides derive the same open and session keys", () => {
    const ps = newX25519(),
      pe = newX25519(),
      hs = newX25519(),
      he = newX25519();
    expect(hex(hostOpenKey(hs, ps.pub, pe.pub))).toBe(hex(phoneOpenKey(ps, pe, hs.pub)));
    const p = phoneSessionKeys(ps, pe, hs.pub, he.pub);
    const h = hostSessionKeys(hs, he, ps.pub, pe.pub);
    expect(hex(h.c2h)).toBe(hex(p.c2h));
    expect(hex(h.h2c)).toBe(hex(p.h2c));
    expect(hex(p.c2h)).not.toBe(hex(p.h2c));
  });

  it("a box opens only with its key and direction, and not after tampering", () => {
    const key = newX25519().secret;
    const box = seal(key, "c2h", { hello: "world" });
    expect(openBox(key, "c2h", box)).toEqual({ hello: "world" });
    expect(openBox(key, "h2c", box)).toBeNull();
    expect(openBox(newX25519().secret, "c2h", box)).toBeNull();
    const flipped = Buffer.from(box.c, "base64");
    flipped[0] ^= 1;
    expect(openBox(key, "c2h", { ...box, c: flipped.toString("base64") })).toBeNull();
    expect(openBox(key, "c2h", { n: "AAAA", c: box.c })).toBeNull();
  });

  it("a phone without the host's static key can't make a valid open box", () => {
    const ps = newX25519(),
      pe = newX25519(),
      hs = newX25519(),
      impostor = newX25519();
    const box = seal(phoneOpenKey(ps, pe, impostor.pub), "open", { t: "resume" });
    expect(openBox(hostOpenKey(hs, ps.pub, pe.pub), "open", box)).toBeNull();
  });

  it("matches the shared vectors", () => {
    const v = vectors;
    const ps = x25519FromSecret(bytes(v.phoneStatic.secret));
    const pe = x25519FromSecret(bytes(v.phoneEph.secret));
    const hs = x25519FromSecret(bytes(v.hostStatic.secret));
    const he = x25519FromSecret(bytes(v.hostEph.secret));
    expect(hex(ps.pub)).toBe(v.phoneStatic.pub);
    expect(hex(he.pub)).toBe(v.hostEph.pub);
    expect(hex(phoneOpenKey(ps, pe, hs.pub))).toBe(v.openKey);
    const s = hostSessionKeys(hs, he, ps.pub, pe.pub);
    expect(hex(s.c2h)).toBe(v.sessionKeys.c2h);
    expect(hex(s.h2c)).toBe(v.sessionKeys.h2c);
    expect(seal(s.c2h, "c2h", v.box.message, bytes(v.box.nonce))).toEqual(v.box.sealed);
    expect(openBox(s.c2h, "c2h", v.box.sealed)).toEqual(v.box.message);
    const d = pairingDerivations(bytes(v.pairing.secret));
    expect(d).toEqual({ relayToken: v.pairing.relayToken, proof: v.pairing.proof });
    expect(tokenHash(v.tokenHash.token)).toBe(v.tokenHash.hash);
    const id = ed25519FromSecret(bytes(v.identity.secret));
    expect(roomId(id.pub)).toBe(v.identity.room);
    expect(signChallenge(id, v.identity.room, v.identity.nonce)).toBe(v.identity.sig);
  });

  it("the challenge signature verifies with WebCrypto, as the relay checks it", async () => {
    const id = ed25519FromSecret(new Uint8Array(32).fill(7));
    const room = roomId(id.pub);
    const sig = fromB64url(signChallenge(id, room, "n1"), 64)!;
    const key = await webcrypto.subtle.importKey(
      "raw",
      new Uint8Array(id.pub),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const ok = await webcrypto.subtle.verify(
      "Ed25519",
      key,
      new Uint8Array(sig),
      new TextEncoder().encode(`gg-relay-host:${room}:n1`),
    );
    expect(ok).toBe(true);
  });

  it("base64url parsing is strict", () => {
    expect(fromB64url("AAAA", 3)).toEqual(new Uint8Array(3));
    expect(fromB64url("AAAA", 4)).toBeNull();
    expect(fromB64url("AA+A")).toBeNull();
    expect(fromB64url("AAAA=")).toBeNull();
  });
});
