// Settings › Remote › Phone: the desktop pairs, lists and unpairs phones here.
import type http from "node:http";
import type { PhoneStatus } from "@kenkaiiii/gg-protocol";
import { json, readBody } from "../http.js";

/** The part of the bridge the desktop controls. */
export interface PhoneControl {
  status(): PhoneStatus;
  setRelay(url: string): Promise<void>;
  startPairing(): { url: string; expiresAt: number };
  cancelPairing(): void;
  unpair(id: string): Promise<boolean>;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function handlePhoneRoutes(
  phone: PhoneControl | null,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (url !== "/phone" && !url.startsWith("/phone/")) return false;
  if (!phone) {
    json(res, 503, { error: "Phone pairing is still starting. Try again in a moment." });
    return true;
  }
  if (method === "GET" && url === "/phone") {
    json(res, 200, phone.status());
    return true;
  }
  const withBody = (run: (body: Record<string, unknown>) => Promise<void>) => {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let body: Record<string, unknown> = {};
      try {
        const parsed: unknown = raw ? JSON.parse(raw) : {};
        if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      try {
        await run(body);
      } catch (err) {
        json(res, 400, { error: errorText(err) });
      }
    });
    return true;
  };
  if (method === "POST" && url === "/phone/relay") {
    return withBody(async (body) => {
      if (typeof body.url !== "string" || !body.url.trim()) {
        json(res, 400, { error: "url is required" });
        return;
      }
      await phone.setRelay(body.url);
      json(res, 200, phone.status());
    });
  }
  if (method === "POST" && url === "/phone/pair") {
    return withBody(async () => {
      phone.startPairing();
      json(res, 200, phone.status());
    });
  }
  if (method === "POST" && url === "/phone/pair/cancel") {
    return withBody(async () => {
      phone.cancelPairing();
      json(res, 200, phone.status());
    });
  }
  if (method === "POST" && url === "/phone/unpair") {
    return withBody(async (body) => {
      if (typeof body.id !== "string" || !body.id) {
        json(res, 400, { error: "id is required" });
        return;
      }
      if (!(await phone.unpair(body.id))) {
        json(res, 404, { error: "No paired phone with that id." });
        return;
      }
      json(res, 200, phone.status());
    });
  }
  json(res, 404, { error: "unknown phone route" });
  return true;
}
