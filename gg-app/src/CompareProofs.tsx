import { useEffect, useState } from "react";
import {
  cancelWorkspaceRun,
  getWorkspaceRun,
  keepWorkspaceRun,
  startWorkspaceRun,
  type ModelOption,
  type WorkspaceEvidence,
  type WorkspaceRun,
  type WorkspaceRunResponse,
  type WorkspaceRunSide,
} from "./agent";
import { Modal } from "./Modal";
import { useProofMedia } from "./useProofMedia";
import "./CompareProofs.css";

const mediaTypes = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
  ["gif", "image/gif"],
  ["mp4", "video/mp4"],
  ["webm", "video/webm"],
  ["mov", "video/quicktime"],
]);

function Capture({ item, cwd }: { item: WorkspaceEvidence; cwd: string | null }) {
  const path = item.path.replace(/\\/g, "/");
  const root = cwd?.replace(/\\/g, "/").replace(/\/$/, "");
  const type = mediaTypes.get(path.split(".").pop()?.toLowerCase() ?? "");
  // The bridge checks real paths and can refuse media from a different worktree.
  const supported =
    root &&
    path.startsWith(`${root}/.gg/`) &&
    /^\/\.gg\/(proof|browser|device)\//.test(path.slice(root.length)) &&
    !path.split("/").includes("..") &&
    type?.startsWith(`${item.kind}/`);
  const url = useProofMedia(supported ? item.path : undefined, type ?? "");
  const [failed, setFailed] = useState(false);
  if (!supported || failed || url === null) return <span>Media unavailable in this window.</span>;
  if (!url) return <span>Loading media…</span>;
  return item.kind === "image" ? (
    <img alt="Comparison evidence" src={url} onError={() => setFailed(true)} />
  ) : (
    <video
      controls
      preload="metadata"
      aria-label="Comparison recording"
      src={url}
      onError={() => setFailed(true)}
    />
  );
}

// ui-design: keep middot-join — Studio separates compact model and usage readouts this way.
function Result({
  side,
  label,
  onKeep,
  busy,
}: {
  side: WorkspaceRunSide;
  label: string;
  onKeep?: () => void;
  busy: boolean;
}) {
  const { patch, usage, evidence } = side;
  return (
    <article aria-label={`Model ${label}: ${side.model}`}>
      <div className="compare-line">
        <strong>
          {label} · {side.model}
        </strong>
        <span>{side.status}</span>
      </div>
      {side.error && <p role="alert">{side.error}</p>}
      <div>
        <strong>Checks</strong>
        {side.checkError && <p>{side.checkError}</p>}
        {!side.checks.length && !side.checkError && <p>Checks unavailable</p>}
        {side.checks.map((check, i) => (
          <div key={i}>
            <div className="compare-line">
              <code>{check.command}</code>
              <span>{check.status}</span>
            </div>
            {check.failure && (
              <details>
                <summary>Failure output</summary>
                <pre>{check.failure}</pre>
              </details>
            )}
          </div>
        ))}
      </div>
      <div>
        <strong>Patch</strong>
        <p>
          {patch
            ? `${patch.files} files · +${patch.additions} −${patch.deletions} · ${patch.binary} binary`
            : "Totals unavailable"}
        </p>
      </div>
      <div>
        <strong>Main agent tokens</strong>
        {usage ? (
          <>
            <p>
              {usage.inputTokens} input · {usage.outputTokens} output
            </p>
            <p>
              Cache: {usage.cacheRead} read · {usage.cacheWrite} written
            </p>
          </>
        ) : (
          <p>Usage unavailable</p>
        )}
      </div>
      <div className="compare-evidence">
        <strong>Proof</strong>
        {!evidence.some((item) => item.kind === "proof") && <p>Proof unavailable</p>}
        {evidence.map((item, i) =>
          item.kind === "proof" ? (
            <p key={i}>
              {item.stage} · {item.id}
            </p>
          ) : (
            <Capture key={`${i}:${item.path}`} item={item} cwd={side.cwd} />
          ),
        )}
      </div>
      {onKeep && (
        <button type="button" className="key" disabled={busy} onClick={onKeep}>
          Keep {label}
        </button>
      )}
    </article>
  );
}

function active(run: WorkspaceRun) {
  return ["starting", "running", "cancelling"].includes(run.status);
}

export function CompareProofs({
  conversationId,
  models,
  modelsFailed,
  onClose,
}: {
  conversationId: string;
  models: readonly ModelOption[];
  modelsFailed: boolean;
  onClose: () => void;
}) {
  const [snapshot, setSnapshot] = useState<WorkspaceRunResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [choices, setChoices] = useState<[string, string]>(["", ""]);
  const [prompt, setPrompt] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const run = snapshot?.state === "run" ? snapshot.run : null;
  const polling = run && active(run) ? run.runId : undefined;
  const initial = snapshot === null;

  useEffect(() => {
    if (busy || (!initial && !polling)) return;
    let stopped = false;
    let timer: number;
    async function refresh() {
      try {
        const result = polling
          ? await getWorkspaceRun(conversationId, polling)
          : await getWorkspaceRun(conversationId);
        if (stopped) return;
        setSnapshot(result);
        setError("");
        if (result.state !== "run" || !active(result.run) || !polling) return;
      } catch {
        if (stopped) return;
        setError("Couldn’t refresh the comparison. Retrying…");
      }
      timer = window.setTimeout(refresh, 1500);
    }
    if (initial) void refresh();
    else timer = window.setTimeout(refresh, 1500);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [conversationId, initial, polling, busy]);

  const available = models.filter(
    (m) => !m.unavailable && m.supportsTools !== false && !m.billing?.paid,
  );
  const ready =
    !busy &&
    !modelsFailed &&
    confirmed &&
    prompt.trim().length > 0 &&
    prompt.length <= 100_000 &&
    choices[0] !== choices[1] &&
    choices.every((id) => id && available.some((m) => m.id === id));

  async function perform(action: "start" | "cancel" | 0 | 1) {
    if (busy || (action === "start" && !ready)) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      let result: WorkspaceRunResponse;
      if (action === "start") {
        setConfirmed(false);
        result = await startWorkspaceRun({
          conversationId,
          models: choices,
          prompt,
          confirmExtraUsage: true,
        });
      } else {
        if (!run) return;
        result =
          action === "cancel"
            ? await cancelWorkspaceRun(conversationId, run.runId)
            : await keepWorkspaceRun(conversationId, run.runId, action);
        if (typeof action === "number" && result.state === "run")
          setNotice(`Opened ${action === 0 ? "A" : "B"} in another window.`);
      }
      if (action === "start" && result.state === "unsupported") setError(result.reason);
      else setSnapshot(result);
    } catch {
      setError(
        action === "start"
          ? "Couldn’t start. Check model availability or reopen to check for an active comparison."
          : action === "cancel"
            ? "Couldn’t cancel. Check progress and try again."
            : "Couldn’t open that session. Check that its worktree is still available.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Compare proofs" className="compare-proofs" onClose={onClose}>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {initial ? (
        <p role="status">Checking for a comparison…</p>
      ) : run ? (
        <div className="compare-stack">
          <div className="compare-line">
            <strong role="status">Comparison: {run.status}</strong>
            <code>Base {run.head.slice(0, 10)}</code>
            {active(run) ? (
              <button
                type="button"
                className="key"
                disabled={busy || run.status === "cancelling"}
                onClick={() => void perform("cancel")}
              >
                {run.status === "cancelling" ? "Cancelling…" : "Cancel comparison"}
              </button>
            ) : (
              <button
                type="button"
                className="key"
                disabled={busy}
                onClick={() => {
                  setSnapshot({ state: "idle", reason: "" });
                  setNotice("");
                  setError("");
                  setChoices(["", ""]);
                  setPrompt("");
                }}
              >
                New comparison
              </button>
            )}
          </div>
          {run.status === "stale" && (
            <p role="alert">The checkout changed. Start a new comparison.</p>
          )}
          <div className="compare-pair">
            {([0, 1] as const).map((i) => {
              const side = run.sides[i];
              const canKeep =
                !active(run) &&
                run.status !== "stale" &&
                side.cwd &&
                side.sessionPath &&
                ["completed", "failed", "cancelled"].includes(side.status);
              return (
                <Result
                  key={i}
                  side={side}
                  label={i ? "B" : "A"}
                  busy={busy}
                  onKeep={canKeep ? () => void perform(i) : undefined}
                />
              );
            })}
          </div>
          <p>
            {active(run)
              ? "You can close this dialog and return while both runs continue."
              : "Keep opens the chosen session in another window. Nothing is merged or deleted."}
          </p>
        </div>
      ) : snapshot.state === "unsupported" || snapshot.state === "stale" ? (
        <div className="compare-stack">
          <p role="alert">{snapshot.reason}</p>
          <button type="button" className="key" onClick={() => setSnapshot(null)}>
            Refresh comparison
          </button>
        </div>
      ) : (
        <form
          className="compare-stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void perform("start");
          }}
        >
          <p>
            Both models start at the same Git commit in separate worktrees, without uncommitted
            edits. GG runs the same detected checks on each result.
          </p>
          <div className="compare-pair">
            {([0, 1] as const).map((i) => (
              <label key={i}>
                Model {i ? "B" : "A"}
                <select
                  className="modal-input"
                  required
                  disabled={busy || modelsFailed}
                  value={choices[i]}
                  onChange={(e) => {
                    const next: [string, string] = [...choices];
                    next[i] = e.target.value;
                    setChoices(next);
                    setConfirmed(false);
                  }}
                >
                  <option value="">Choose a model</option>
                  {available.map((m) => (
                    <option key={m.id} value={m.id} disabled={m.id === choices[1 - i]}>
                      {m.name} · {m.endpoint ?? m.provider}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {modelsFailed ? (
            <p role="alert">Model list unavailable.</p>
          ) : (
            available.length < 2 && (
              <p role="status">
                Two available models with tool support and no separate paid-mode confirmation are
                required.
              </p>
            )
          )}
          <label>
            Prompt for both models
            <textarea
              className="modal-input"
              rows={5}
              maxLength={100000}
              required
              disabled={busy}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </label>
          <div className="compare-line">
            <label className="compare-confirm">
              <input
                type="checkbox"
                disabled={busy}
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I confirm extra usage for both runs, including any API charges.
            </label>
            <button className="key primary" type="submit" disabled={!ready}>
              {busy ? "Starting…" : "Start comparison"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
