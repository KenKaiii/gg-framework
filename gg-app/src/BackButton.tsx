import { PixelIcon } from "./PixelIcon";
/**
 * Reusable chevron back button. Uses the shared button system (ghost pill) so
 * its radius/sizing matches every other chrome button. Keep it presentational
 * — the caller owns what "back" means.
 */
export function BackButton({
  onClick,
  label = "Back",
}: {
  onClick: () => void;
  label?: string;
}): React.ReactElement {
  return (
    <button className="btn btn-ghost btn-icon" onClick={onClick} aria-label={label} title={label}>
      <PixelIcon name="back" />
    </button>
  );
}
