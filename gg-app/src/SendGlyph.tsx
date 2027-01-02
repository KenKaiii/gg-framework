import { useState } from "react";
import { ICON_GRID, ICONS } from "./icons";

/**
 * The send key's face: the icon set's arrow, brightening while there's a draft and
 * flying out on every send, and its stop square while a run goes. The key's
 * state lives on the button (Deck.css).
 */
const VIEW = `0 0 ${ICON_GRID} ${ICON_GRID}`;

export function SendGlyph({ sendCount }: { readonly sendCount: number }): React.ReactElement {
  // Only sends after mount launch: a remounted composer must not replay one.
  const [base] = useState(sendCount);
  const launch = sendCount - base;
  // Vendored constant markup (icons.ts), never user input.
  const arrow = { __html: ICONS.send };
  return (
    <span className="sk-clip" aria-hidden="true">
      <svg
        className="sk sk-arrow"
        key={`arrow-${launch}`}
        data-rise={launch > 0 || undefined}
        width="16"
        height="16"
        viewBox={VIEW}
        dangerouslySetInnerHTML={arrow}
      />
      <svg
        className="sk sk-stop"
        width="12"
        height="12"
        viewBox={VIEW}
        dangerouslySetInnerHTML={{ __html: ICONS.stop }}
      />
      {launch > 0 && (
        <svg
          className="sk sk-fly"
          key={`fly-${launch}`}
          width="16"
          height="16"
          viewBox={VIEW}
          dangerouslySetInnerHTML={arrow}
        />
      )}
    </span>
  );
}
