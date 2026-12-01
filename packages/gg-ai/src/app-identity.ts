export interface AppIdentity {
  /** Product name shown to users in errors and sign-in pages, e.g. "GG Coder". */
  name: string;
  /** Sent where a provider needs a User-Agent; never another vendor's. */
  userAgent: string;
}

const DEFAULT_IDENTITY: AppIdentity = {
  name: "GG Coder",
  userAgent: "ggcoder (+https://github.com/KenKaiii/gg-coder)",
};

let identity: AppIdentity = DEFAULT_IDENTITY;

/** Set the app name and User-Agent the framework uses. Omitted fields keep their current value. */
export function configureAppIdentity(next: Partial<AppIdentity>): void {
  identity = { ...identity, ...next };
}

export function getAppIdentity(): AppIdentity {
  return identity;
}

/** Restore the GG Coder defaults (tests). */
export function resetAppIdentity(): void {
  identity = DEFAULT_IDENTITY;
}
