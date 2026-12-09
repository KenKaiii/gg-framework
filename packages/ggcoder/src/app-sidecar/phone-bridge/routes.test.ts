import { afterEach, beforeEach, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { PhoneStatus } from "@kenkaiiii/gg-protocol";
import { handlePhoneRoutes, type PhoneControl } from "./routes.js";
import { validRelayUrl } from "./pairing.js";

function fakeControl(): PhoneControl & { state: PhoneStatus } {
  const state: PhoneStatus = { relay: null, online: false, phones: [], pairing: null };
  return {
    state,
    status: () => structuredClone(state),
    setRelay: async (url) => {
      const clean = validRelayUrl(url);
      if (!clean)
        throw new Error("The relay must be a wss:// address (ws:// only on this network).");
      state.relay = clean;
    },
    startPairing: () => {
      if (!state.relay) throw new Error("Set the relay address first.");
      state.pairing = { url: "ggcoder://pair?d=x", expiresAt: 1 };
      return state.pairing;
    },
    cancelPairing: () => {
      state.pairing = null;
    },
    unpair: async (id) => {
      const before = state.phones.length;
      state.phones = state.phones.filter((p) => p.id !== id);
      return state.phones.length < before;
    },
  };
}

let server: http.Server;
let base: string;
let control: (PhoneControl & { state: PhoneStatus }) | null;

beforeEach(async () => {
  control = fakeControl();
  server = http.createServer((req, res) => {
    if (!handlePhoneRoutes(control, req, res, req.url ?? "/", req.method ?? "GET")) {
      res.writeHead(418).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise((r) => server.close(r));
});

const call = async (method: string, path: string, body?: unknown, raw?: string) => {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  return {
    status: res.status,
    body: (await res.json().catch(() => null)) as Record<string, unknown>,
  };
};

describe("/phone routes", () => {
  it("reports status and leaves other routes alone", async () => {
    expect(await call("GET", "/phone")).toEqual({
      status: 200,
      body: { relay: null, online: false, phones: [], pairing: null },
    });
    expect((await fetch(`${base}/phonebook`)).status).toBe(418);
  });

  it("sets the relay, refusing plain ws:// to the internet", async () => {
    expect((await call("POST", "/phone/relay", { url: "ws://relay.example.com" })).status).toBe(
      400,
    );
    expect((await call("POST", "/phone/relay", {})).status).toBe(400);
    const ok = await call("POST", "/phone/relay", { url: "wss://relay.example.com/" });
    expect(ok).toMatchObject({ status: 200, body: { relay: "wss://relay.example.com" } });
  });

  it("starts and cancels pairing, needing a relay first", async () => {
    expect(await call("POST", "/phone/pair")).toMatchObject({
      status: 400,
      body: { error: "Set the relay address first." },
    });
    await call("POST", "/phone/relay", { url: "wss://relay.example.com" });
    expect((await call("POST", "/phone/pair")).body.pairing).toMatchObject({
      url: "ggcoder://pair?d=x",
    });
    expect((await call("POST", "/phone/pair/cancel")).body.pairing).toBeNull();
  });

  it("unpairs a phone by id", async () => {
    control!.state.phones = [
      {
        id: "p1",
        name: "iPhone",
        platform: "ios",
        pairedAt: 1,
        lastSeenAt: null,
        connected: false,
      },
    ];
    expect((await call("POST", "/phone/unpair", { id: "nope" })).status).toBe(404);
    expect((await call("POST", "/phone/unpair", {})).status).toBe(400);
    expect(await call("POST", "/phone/unpair", { id: "p1" })).toMatchObject({
      status: 200,
      body: { phones: [] },
    });
  });

  it("rejects bad JSON and answers 503 before the bridge starts", async () => {
    expect((await call("POST", "/phone/relay", undefined, "{nope")).status).toBe(400);
    control = null;
    expect((await call("GET", "/phone")).status).toBe(503);
  });
});
