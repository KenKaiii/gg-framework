import { useState } from "react";
import type { VisualMedia } from "./agent";
import { useProofMedia } from "./useProofMedia";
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
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const poster = useProofMedia(video.poster, "image/jpeg");
  const src = useProofMedia(attempt ? video.path : undefined, video.mediaType, attempt);
  const loading = attempt > 0 && src === undefined;
  const name = basename(video.path);
  const length = clipLength(video.durationMs);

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
          onError={() => {
            setAttempt(0);
            setFailed(true);
          }}
          aria-label={name}
        />
      ) : (
        <button
          type="button"
          className="img-open video-open"
          aria-label={`Play ${name}${length ? `, ${length}` : ""}`}
          title={video.path}
          aria-busy={loading}
          disabled={loading}
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          {poster ? (
            <img className="video-poster" src={poster} alt="" onLoad={onLoad} />
          ) : (
            <span className="video-poster video-poster-blank" aria-hidden="true" />
          )}
          <span className="video-play" aria-hidden="true">
            <SolarIcon name={loading ? "reload" : "play"} />
          </span>
          {length && <span className="video-length">{length}</span>}
        </button>
      )}
      {(failed || src === null) && (
        <figcaption className="video-error" role="status">
          Couldn't load this recording.
        </figcaption>
      )}
    </figure>
  );
}
