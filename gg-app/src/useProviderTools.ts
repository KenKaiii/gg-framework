import { useCallback, useEffect, useRef, useState } from "react";
import { openUrl, providerTools, type ProviderToolsStatus } from "./agent";

export function useProviderTools(enabled: boolean) {
  const [status, setStatus] = useState<ProviderToolsStatus | null>(null);
  const [busy, setBusy] = useState<"check" | "install" | null>(null);
  const [failed, setFailed] = useState(false);
  const [checked, setChecked] = useState(false);
  const sequence = useRef<symbol | null>(null);
  const returning = useRef(false);
  const request = useCallback(async (action: "status" | "check" | "install") => {
    const id = Symbol();
    sequence.current = id;
    if (action !== "status") setBusy(action);
    try {
      const next = await providerTools(action);
      if (id !== sequence.current) return;
      setStatus(next);
      setFailed(false);
      if (action === "check") setChecked(true);
    } catch {
      if (id === sequence.current) setFailed(true);
    } finally {
      if (id === sequence.current) setBusy(null);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void request("status");
    const onFocus = () => {
      if (!returning.current) return;
      returning.current = false;
      void request("check");
    };
    window.addEventListener("focus", onFocus);
    return () => {
      sequence.current = null;
      window.removeEventListener("focus", onFocus);
    };
  }, [enabled, request]);

  useEffect(() => {
    const phase = status?.claude.phase;
    if (!enabled || failed || busy || !phase || phase === "idle" || phase === "failed") return;
    const timer = window.setTimeout(() => void request("status"), 650);
    return () => window.clearTimeout(timer);
  }, [enabled, status, failed, busy, request]);

  const ollama = status?.ollama;
  const problem = failed
    ? "Couldn’t read tool status."
    : ollama?.probeFailed
      ? "Couldn’t read the Ollama client version."
      : ollama?.checkFailed
        ? "Couldn’t check for Ollama updates."
        : null;
  return {
    status,
    busy,
    problem,
    checked,
    check: () => void request("check"),
    install: () => void request("install"),
    download: () => {
      returning.current = true;
      void openUrl("https://ollama.com/download");
    },
  };
}
