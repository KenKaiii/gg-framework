import { openProjectPath, type Proof, type ProofStage, type VisualMedia } from "./agent";
import { useProofMedia } from "./useProofMedia";
import { ImageCard } from "./ImageCard";
import { Icon } from "./Icon";
import { StatusGlyph, type SessionStatus } from "./StatusGlyph";
import { VideoCard } from "./VideoCard";
import { proofState } from "./proof-items";
import { useRememberedToggle } from "./remembered-toggle";

const MAX_EVIDENCE = 4;

const TARGET: Record<
  Proof["target"],
  { icon: "globe" | "phone" | "monitor" | "term"; label: string }
> = {
  web: { icon: "globe", label: "web page" },
  phone: { icon: "phone", label: "phone app" },
  desktop: { icon: "monitor", label: "desktop app" },
  cli: { icon: "term", label: "command line" },
};

/** The status column's mark for a step: the sidebar's glyphs. */
function stepGlyph(status: Proof["steps"][number]["status"], stage: ProofStage): SessionStatus {
  if (status === "pass") return "ok";
  if (status === "fail") return "bad";
  return status === "pending" && stage === "running" ? "run" : "idle";
}

const STEP_WORD: Record<Proof["steps"][number]["status"], string> = {
  pass: "passed",
  fail: "failed",
  pending: "not run yet",
  skipped: "skipped",
};

function ProofImage({ media, onLoad }: { media: VisualMedia; onLoad?: () => void }) {
  const src = useProofMedia(media.path, media.mediaType);
  if (!src) return <span className="proof-shot-wait" aria-hidden="true" />;
  return (
    <ImageCard
      src={src}
      alt={media.label ?? media.path.split(/[/\\]/).pop() ?? "screenshot"}
      path={media.path}
      title={media.path}
      onLoad={onLoad}
    />
  );
}

/**
 * A Proof the agent recorded: what was checked, each step's result, the
 * screenshots and recordings that show it, and the verdict. One card per
 * Proof; it moves from plan to verdict in place.
 */
export function ProofCard({
  proof,
  onGrow,
}: {
  proof: Proof;
  onGrow?: () => void;
}): React.ReactElement {
  const target = TARGET[proof.target] ?? TARGET.web;
  const { word, detail } = proofState(proof);
  const shown = proof.evidence.slice(0, MAX_EVIDENCE);
  const more = proof.evidence.length - shown.length;
  const report = proof.reportPath;
  const [expanded, setExpanded] = useRememberedToggle(`proof:${proof.id}`, false);
  const foldable =
    proof.stage === "pass" && Boolean(proof.summary || proof.steps.length || shown.length);
  const verdict = (
    <span className="chat-card-state">
      <b>{word}</b> <span>{detail}</span>
    </span>
  );
  return (
    <div
      className={`proof-card proof-${proof.stage}`}
      role="group"
      aria-label={`Proof: ${proof.title}, ${word}`}
    >
      <div className="chat-card-head">
        <Icon name={target.icon} />
        <span className="chat-card-ref">Proof</span>
        <span className="chat-card-sub">{target.label}</span>
        {report && (
          <button
            type="button"
            className="ilink chat-card-link"
            title={report}
            onClick={() => void openProjectPath(report)}
          >
            Open report
          </button>
        )}
      </div>
      <div className="proof-result">
        <p className="chat-card-title">{proof.title}</p>
        {foldable ? (
          <button
            className="tool-block-head"
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <Icon
              name="chevr"
              size={12}
              className={expanded ? "tool-chevron is-open" : "tool-chevron"}
            />
            {verdict}
          </button>
        ) : (
          verdict
        )}
      </div>
      {(!foldable || expanded) && (
        <>
          {proof.summary && <p className="proof-summary">{proof.summary}</p>}
          {proof.steps.length > 0 && (
            <ol className="proof-steps">
              {proof.steps.map((s, i) => (
                <li key={i} className={`proof-step proof-step-${s.status}`}>
                  <StatusGlyph status={stepGlyph(s.status, proof.stage)} />
                  <span className="proof-step-text">
                    <span className="proof-step-title">{s.title}</span>
                    <span className="sr-only">, {STEP_WORD[s.status]}</span>
                    {s.detail && <span className="proof-step-detail">{s.detail}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {shown.length > 0 && (
            <div className="img-grid proof-evidence">
              {shown.map((m) =>
                m.kind === "video" ? (
                  <VideoCard key={m.path} video={m} onLoad={onGrow} />
                ) : (
                  <ProofImage key={m.path} media={m} onLoad={onGrow} />
                ),
              )}
            </div>
          )}
          {more > 0 && report && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => void openProjectPath(report)}
            >
              {more} more in the report
            </button>
          )}
        </>
      )}
    </div>
  );
}
