import { useEffect, useState } from "react";
import { proofMediaUrl, type VisualMedia } from "./agent";
import { SolarIcon } from "./SolarIcon";
import { clipLength } from "./proof-items";

const basename = (p: string): string => p.split(/[/\\]/).pop() ?? p;

/**
 * A recording the agent made: its poster with a play key, which turns into the
 * playing video. The bytes load only when asked (they come through Rust).
 * The box takes the clip's shape up front, so loading never moves the chat.
 */
export function VideoCard({
  video,
  onLoad,
}: {
  video: VisualMedia;
  onLoad?: () => void;
}): React.ReactElement {
  const [poster, setPoster] = useState<string | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const name = basename(video.path);
  const length = clipLength(video.durationMs);

  useEffect(() => {
    if (!video.poster) return;
    let alive = true;
    proofMediaUrl(video.poster, "image/jpeg").then(
      (url) => alive && setPoster(url),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [video.poster]);

  const play = async (): Promise<void> => {
    setState("loading");
    try {
      setSrc(await proofMediaUrl(video.path, video.mediaType));
      setState("idle");
    } catch {
      setState("failed");
    }
  };

  const shape =
    video.width && video.height
      ? ({ "--vw": video.width, "--vh": video.height } as React.CSSProperties)
      : undefined;
  return (
    <figure className="img-card video-card" style={shape} data-sized={shape ? "" : undefined}>
      {src ? (
        <video
          className="video-player"
          src={src}
          poster={poster ?? undefined}
          controls
          autoPlay
          playsInline
          onLoadedMetadata={onLoad}
          aria-label={name}
        />
      ) : (
        <button
          type="button"
          className="img-open video-open"
          aria-label={`Play ${name}${length ? `, ${length}` : ""}`}
          title={video.path}
          aria-busy={state === "loading"}
          disabled={state === "loading"}
          onClick={() => void play()}
        >
          {poster ? (
            <img className="video-poster" src={poster} alt="" onLoad={onLoad} />
          ) : (
            <span className="video-poster video-poster-blank" aria-hidden="true" />
          )}
          <span className="video-play" aria-hidden="true">
            <SolarIcon name={state === "loading" ? "reload" : "play"} />
          </span>
          {length && <span className="video-length">{length}</span>}
        </button>
      )}
      {state === "failed" && (
        <figcaption className="video-error" role="status">
          Couldn't load this recording.
        </figcaption>
      )}
    </figure>
  );
}
