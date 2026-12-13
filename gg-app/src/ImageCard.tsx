import { useEffect, useMemo, useRef, useState } from "react";
import { reservedImageProps } from "./image-size";
import { SolarIcon } from "./SolarIcon";
import { saveChatImage } from "./agent";
import { useProofMedia } from "./useProofMedia";
import { toast } from "./toast";
import { openImage } from "./ImageViewer";

const LAST_DIR_KEY = "gg-image-dir";

function lastDirectory(): string | null {
  try {
    return localStorage.getItem(LAST_DIR_KEY);
  } catch {
    return null;
  }
}

function rememberDirectory(savedPath: string): void {
  const dir = savedPath.replace(/[/\\][^/\\]*$/, "");
  try {
    if (dir) localStorage.setItem(LAST_DIR_KEY, dir);
  } catch {
    /* ignore */
  }
}

/**
 * Save this image wherever the user picks: the original file when it has one
 * (full size, never the smaller chat preview), else the in-memory image.
 */
function SaveImageButton({
  src,
  path,
  name,
}: {
  src: string;
  path?: string;
  name: string;
}): React.ReactElement {
  const [saving, setSaving] = useState(false);
  const saveImage = async (): Promise<void> => {
    setSaving(true);
    try {
      const saved = await saveChatImage({ path, src, directory: lastDirectory() });
      if (!saved) return; // cancelled: not an error, say nothing
      rememberDirectory(saved);
      toast(`Saved ${saved.split(/[/\\]/).pop() ?? name}`, "success");
    } catch (e) {
      toast(`Could not save image: ${String(e)}`, "error");
    } finally {
      setSaving(false);
    }
  };
  return (
    <button
      type="button"
      className="img-save"
      data-dust=""
      aria-label={`Save ${name}`}
      title="Save image"
      disabled={saving}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void saveImage();
      }}
    >
      <SolarIcon name="download" />
    </button>
  );
}

/**
 * An image in the chat (tool output or a reply's markdown image): just the
 * picture, which opens in the app's expanded view, and a save button that
 * shows on its corner on hover. `inline` renders span-only markup, for use
 * inside a <p>.
 */
export function ImageCard({
  src,
  alt,
  path,
  original,
  caption,
  title,
  inline = false,
  className,
  onLoad,
  onError,
}: {
  src: string;
  alt: string;
  /** The image's file, when it has one: opens on click and is what gets saved. */
  path?: string;
  /** Set when `src` is a downscaled preview of this file: the viewer opens the file. */
  original?: string;
  /** Text under the image; omitted for images without a file. */
  caption?: string;
  title?: string;
  inline?: boolean;
  className?: string;
  onLoad?: () => void;
  onError?: () => void;
}): React.ReactElement {
  const Root = inline ? "span" : "figure";
  const name = caption ?? path?.split(/[/\\]/).pop() ?? "image";
  // Tool events and restored history carry terminal-sized previews, even on Retina.
  const shot =
    original &&
    src.startsWith("data:") &&
    /(?:^|[\\/])\.gg[\\/](browser|device)[\\/][^\\/]+\.(png|jpe?g)$/i.test(original)
      ? original
      : null;
  const thumb = useRef<HTMLImageElement>(null);
  const [near, setNear] = useState<string | null>(null);
  const sharp = useProofMedia(
    near && near === shot ? near : undefined,
    shot && /\.png$/i.test(shot) ? "image/png" : "image/jpeg",
  );
  useEffect(() => {
    const img = thumb.current;
    if (!shot || !img || typeof IntersectionObserver === "undefined") return;
    // Opening a long session shouldn't fetch and decode every capture in it.
    const observer = new IntersectionObserver(
      ([entry]) => setNear(entry.isIntersecting ? shot : null),
      { rootMargin: "240px" },
    );
    observer.observe(img);
    return () => observer.disconnect();
  }, [shot]);

  // Reserve the same box for both sources so a sharper image never moves the chat.
  const sized = useMemo(() => reservedImageProps(src), [src]);
  const image = (
    <img
      ref={thumb}
      className="img-thumb"
      src={sharp ?? src}
      alt={alt}
      onLoad={sharp && sized.style ? undefined : onLoad}
      onError={sharp ? () => setNear(null) : onError}
      {...sized}
    />
  );
  return (
    <Root
      className={`img-card img-card-clickable${className ? ` ${className}` : ""}`}
      data-capture={shot ? true : undefined}
    >
      <button
        type="button"
        className="img-open"
        aria-label={`Open ${name}`}
        title={title ?? caption}
        onClick={(e) => {
          // A markdown image can sit inside a link; opening the image must not follow it too.
          e.preventDefault();
          e.stopPropagation();
          if (sharp && thumb.current?.complete && thumb.current.naturalWidth) {
            openImage(sharp, e.currentTarget, alt);
          } else openImage(src, e.currentTarget, alt, original);
        }}
      >
        {image}
      </button>
      <SaveImageButton src={src} path={path} name={name} />
    </Root>
  );
}
