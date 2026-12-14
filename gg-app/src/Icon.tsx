import { ICON_GRID, ICONS, type IconName } from "./icons";

/** A Framework7 glyph in currentColor; decorative, so its button carries the name. */
export function Icon({
  name,
  size = 14,
  className,
}: {
  readonly name: IconName;
  readonly size?: number;
  readonly className?: string;
}): React.ReactElement {
  return (
    <svg
      className={`ui-icon${className ? ` ${className}` : ""}`}
      data-icon={name}
      width={size}
      height={size}
      viewBox={`0 0 ${ICON_GRID} ${ICON_GRID}`}
      aria-hidden="true"
      focusable="false"
      // Vendored constant markup (icons.ts), never user input.
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}
