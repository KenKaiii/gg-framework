import { useId, useSyncExternalStore } from "react";
import type * as FileIconsData from "./file-icons-data";
import "./FileIcon.css";

export type FileIconData = typeof FileIconsData;

let data: FileIconData | null = null;
let pending: Promise<FileIconData | null> | null = null;
const listeners = new Set<() => void>();

/** Loads the icon set once (a lazy chunk, kept out of startup); null if the chunk fails, so a later call retries. */
export function loadFileIcons(): Promise<FileIconData | null> {
  pending ??= import("./file-icons-data").then(
    (m) => {
      data = m;
      for (const l of listeners) l();
      return m;
    },
    () => {
      pending = null;
      return null;
    },
  );
  return pending;
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  void loadFileIcons();
  return () => listeners.delete(onChange);
}

const own = (table: Readonly<Record<string, string>>, key: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;

/** Pure: the icon for a file or folder name (or path). Full name first, then each dotted suffix, longest first. */
export function fileIconKey(name: string, dir: boolean, d: FileIconData): string {
  const base = (
    name
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .pop() ?? ""
  ).toLowerCase();
  if (dir) return own(d.FOLDERS, base) ?? d.FOLDER;
  const named = own(d.NAMES, base);
  if (named) return named;
  for (let i = base.indexOf("."); i >= 0; i = base.indexOf(".", i + 1)) {
    const byExt = own(d.EXTENSIONS, base.slice(i + 1));
    if (byExt) return byExt;
  }
  return d.FILE;
}

/** A file or folder's type icon from Symbols; an empty box of the same size until the set loads. Decorative. */
export function FileIcon({
  name,
  dir = false,
  size = 14,
  className,
}: {
  readonly name: string;
  readonly dir?: boolean;
  readonly size?: number;
  readonly className?: string;
}): React.ReactElement {
  const d = useSyncExternalStore(subscribe, () => data);
  // Gradient and mask ids must be unique in the page, and a name can show many times.
  const uid = `fi${useId().replace(/[^\w-]/g, "")}-`;
  const key = d ? fileIconKey(name, dir, d) : null;
  const body = d && key ? (d.ICONS[key] ?? "") : "";
  return (
    <svg
      className={`file-icon${className ? ` ${className}` : ""}`}
      data-file-icon={key ?? undefined}
      width={size}
      height={size}
      viewBox={(d && key && own(d.VIEWBOXES, key)) || "0 0 24 24"}
      fill="none"
      aria-hidden="true"
      focusable="false"
      // Vendored constant markup (file-icons-data.ts), never user input.
      dangerouslySetInnerHTML={{ __html: body.split("fiid-").join(uid) }}
    />
  );
}
