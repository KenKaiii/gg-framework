import { useEffect } from "react";
import { installDust } from "./dust";

/** Turn on the Studio's dust fill for this window (once, at the shell). */
export function useDust(): void {
  useEffect(() => installDust(document), []);
}
