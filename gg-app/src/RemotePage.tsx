import { useState } from "react";
import { useSettingsPageReady } from "./settings-ready";
import { PhoneSection } from "./PhoneSection";

/** Settings → Phone: pair GG Coder on your phone with this computer. */
export function RemotePage(): React.ReactElement {
  const [read, setRead] = useState(false);
  // The relay and Link rows would flip from Off once the status lands.
  useSettingsPageReady(read);
  return <PhoneSection onRead={() => setRead(true)} />;
}
