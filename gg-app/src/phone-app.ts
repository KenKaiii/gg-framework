/** GG Coder for iPhone, in beta on TestFlight. */
export const TESTFLIGHT_URL = "https://testflight.apple.com/join/gHGMuU1K";

const SEEN_KEY = "gg.phone-app.seen";

/** The rail's phone key keeps its dot until it has been opened once. */
export function phoneAppSeen(storage: Pick<Storage, "getItem"> = localStorage): boolean {
  try {
    return storage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markPhoneAppSeen(storage: Pick<Storage, "setItem"> = localStorage): void {
  try {
    storage.setItem(SEEN_KEY, "1");
  } catch {
    // Storage off: the dot comes back next launch, nothing worse.
  }
}
