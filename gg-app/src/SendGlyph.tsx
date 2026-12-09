import { useState } from "react";
import { SOLAR_ICONS } from "./solar-icons";

/**
 * The send key's face: Solar's arrow, brightening while there's a draft and
 * flying out on every send, and its stop square while a run goes. The key's
 * state lives on the button (Deck.css).
 */
export function SendGlyph({ sendCount }: { readonly sendCount: number }): React.ReactElement {
  // Only sends after mount launch: a remounted composer must not replay one.
  const [base] = useState(sendCount);
  const launch = sendCount - base;
  // Vendored constant markup (solar-icons.ts), never user input.
  const arrow = { __html: SOLAR_ICONS.send };
  return (
    <span className="sk-clip" aria-hidden="true">
      <svg
        className="sk sk-arrow"
        key={`arrow-${launch}`}
        data-rise={launch > 0 || undefined}
        width="16"
        height="16"
        viewBox="0 0 24 24"
        dangerouslySetInnerHTML={arrow}
      />
      <svg
        className="sk sk-stop"
        width="12"
        height="12"
        viewBox="0 0 24 24"
        dangerouslySetInnerHTML={{ __html: SOLAR_ICONS.stop }}
      />
      {launch > 0 && (
        <svg
          className="sk sk-fly"
          key={`fly-${launch}`}
          width="16"
          height="16"
          viewBox="0 0 24 24"
          dangerouslySetInnerHTML={arrow}
        />
      )}
    </span>
  );
}
