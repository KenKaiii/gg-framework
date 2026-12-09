import { useMemo, useState } from "react";
import { reservedImageProps } from "./image-size";
import { SolarIcon } from "./SolarIcon";
import { saveChatImage } from "./agent";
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
  // Just the picture, like a photo in a message: its name is the tooltip.
  const sized = useMemo(() => reservedImageProps(src), [src]);
  const image = (
    <img className="img-thumb" src={src} alt={alt} onLoad={onLoad} onError={onError} {...sized} />
  );
  return (
    <Root className={`img-card img-card-clickable${className ? ` ${className}` : ""}`}>
      <button
        type="button"
        className="img-open"
        aria-label={`Open ${name}`}
        title={title ?? caption}
        onClick={(e) => {
          // A markdown image can sit inside a link; opening the image must not follow it too.
          e.preventDefault();
          e.stopPropagation();
          openImage(src, e.currentTarget, alt, original);
        }}
      >
        {image}
      </button>
      <SaveImageButton src={src} path={path} name={name} />
    </Root>
  );
}
