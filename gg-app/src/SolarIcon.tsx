import { SOLAR_ICONS, type SolarIconName } from "./solar-icons";

/** A Solar (Linear) glyph in currentColor; decorative, so its button carries the name. */
export function SolarIcon({
  name,
  size = 14,
  className,
}: {
  readonly name: SolarIconName;
  readonly size?: number;
  readonly className?: string;
}): React.ReactElement {
  return (
    <svg
      className={`solar${className ? ` ${className}` : ""}`}
      data-icon={name}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      // Vendored constant markup (solar-icons.ts), never user input.
      dangerouslySetInnerHTML={{ __html: SOLAR_ICONS[name] }}
    />
  );
}
