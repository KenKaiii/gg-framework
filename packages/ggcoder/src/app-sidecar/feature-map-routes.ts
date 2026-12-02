import type http from "node:http";
import { log } from "@kenkaiiii/gg-core";
import type { FeatureMapActRequest } from "@kenkaiiii/gg-protocol";
import type { FeatureMapHandle } from "./feature-map-watch.js";
import { json, readBody } from "./http.js";

const ACT_BODY_BYTES = 4 * 1024;
const ID_MAX = 600;

function actRequest(raw: string): FeatureMapActRequest | null {
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const ok = (v: unknown): v is string =>
      typeof v === "string" && v.length > 0 && v.length <= ID_MAX;
    return ok(o.featureId) && ok(o.actionId)
      ? { featureId: o.featureId, actionId: o.actionId }
      : null;
  } catch {
    return null;
  }
}

/**
 * The Feature map: `GET /feature-map` is the window's current map, `POST /feature-map/act` notes
 * that one of its actions was sent to the agent. Code windows only (`featureMap` null elsewhere).
 */
export function handleFeatureMapRoutes(
  featureMap: FeatureMapHandle | null,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (url !== "/feature-map" && url !== "/feature-map/act") return false;
  if (!featureMap) {
    json(res, 404, { error: "The feature map is only in code windows" });
    return true;
  }
  if (method === "GET" && url === "/feature-map") {
    featureMap
      .snapshot()
      .then((snapshot) => {
        if (!res.destroyed) json(res, 200, snapshot);
      })
      .catch((error: unknown) => {
        log("WARN", "feature-map", "snapshot failed", { error: String(error) });
        if (!res.destroyed) json(res, 500, { error: "Could not check this project's map" });
      });
    return true;
  }
  if (method === "POST" && url === "/feature-map/act") {
    void (async () => {
      const raw = await readBody(req, res, ACT_BODY_BYTES);
      if (raw === null) return;
      const body = actRequest(raw);
      if (!body) {
        json(res, 400, { error: "featureId and actionId are required" });
        return;
      }
      json(res, 200, { ok: await featureMap.act(body.featureId, body.actionId) });
    })().catch((error: unknown) => {
      log("WARN", "feature-map", "act failed", { error: String(error) });
      if (!res.destroyed) json(res, 500, { error: "Could not note the action" });
    });
    return true;
  }
  json(res, 405, { error: "method not allowed" });
  return true;
}
