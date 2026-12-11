import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { encode } from "uqr";
import {
  cancelPhonePairing,
  getPhoneStatus,
  startPhonePairing,
  unpairPhone,
  type PairedPhone,
  type PhoneStatus,
} from "./agent";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { TESTFLIGHT_URL } from "./phone-app";
import { FormActions, LinkPill, Pill, SetNote, SetRow, SetSection, Val } from "./settings-ui";
import { toast } from "./toast";
import { withViewTransition } from "./view-transition";

/** How often the page re-reads the link: quickly while a code waits for a phone. */
const POLL_PAIRING_MS = 1500;
const POLL_IDLE_MS = 5000;
/** Paired phones shown before the list scrolls. */
const VISIBLE_PHONES = 4;

/** The pairing link as a QR code: dark modules on a light plate, as scanners need. */
export function PairingQr({
  value,
  label = "Pairing code. Scan it with GG Coder on your phone",
}: {
  readonly value: string;
  readonly label?: string;
}): React.ReactElement {
  const { data, size } = encode(value, { ecc: "M", border: 0 });
  const cells: string[] = [];
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) cells.push(`M${x} ${y}h1v1h-1z`);
    }),
  );
  return (
    <svg
      className="phone-qr"
      viewBox={`-4 -4 ${size + 8} ${size + 8}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect x={-4} y={-4} width={size + 8} height={size + 8} className="phone-qr-plate" />
      <path d={cells.join("")} className="phone-qr-ink" />
    </svg>
  );
}

function secondsLeft(expiresAt: number): number {
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function lastSeen(p: PairedPhone): string {
  if (p.connected) {
    const paired = new Date(p.pairedAt).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
    });
    return `Paired ${paired}`;
  }
  if (p.lastSeenAt === null) return "Never connected";
  const mins = Math.round((Date.now() - p.lastSeenAt) / 60_000);
  if (mins < 1) return "Last seen just now";
  if (mins < 60) return `Last seen ${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `Last seen ${hours} h ago`;
  return `Last seen ${Math.round(hours / 24)} days ago`;
}

/** Connected phones first, then the most recently seen; never-seen ones last, newest pairing first. */
function byRecency(a: PairedPhone, b: PairedPhone): number {
  if (a.connected !== b.connected) return a.connected ? -1 : 1;
  const seen = (b.lastSeenAt ?? -1) - (a.lastSeenAt ?? -1);
  return seen !== 0 ? seen : b.pairedAt - a.pairedAt;
}

const platformName = (p: string) => (p === "ios" ? "iPhone" : p === "android" ? "Android" : p);

/**
 * Settings › Remote › Phone: GG Coder Mobile drives this computer's sessions
 * through a relay that only passes encrypted messages. Show a single-use code,
 * scan it on the phone; paired phones are listed with Unpair.
 */
export function PhoneSection({ onRead }: { readonly onRead: () => void }): React.ReactElement {
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [getAppCode, setGetAppCode] = useState(false);
  const [, tick] = useState(0);
  const phonesBefore = useRef<Set<string> | null>(null);
  const codeShown = useRef(false);
  // A code closed here stays closed even if a poll already in flight still has it.
  const dropped = useRef<string | null>(null);

  const apply = useCallback((raw: PhoneStatus) => {
    const next = raw.pairing?.url === dropped.current ? { ...raw, pairing: null } : raw;
    const known = phonesBefore.current;
    if (known) {
      const added = next.phones.find((p) => !known.has(p.id));
      if (added) toast(`${added.name} paired.`, "success");
    }
    phonesBefore.current = new Set(next.phones.map((p) => p.id));
    // Used or expired: the code's dialog leaves the way a dismissed one does.
    const closing = codeShown.current && !next.pairing;
    codeShown.current = next.pairing !== null;
    if (closing) withViewTransition(() => setStatus(next));
    else setStatus(next);
  }, []);

  useEffect(() => {
    let alive = true;
    void getPhoneStatus()
      .then((s) => {
        if (alive) apply(s);
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(onRead);
    return () => {
      alive = false;
    };
    // onRead is the page's one-shot readiness hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pairing = status?.pairing ?? null;
  const loaded = status !== null;
  const pairingUrl = pairing?.url ?? null;
  useEffect(() => {
    if (!loaded) return;
    const timer = setInterval(
      () => {
        void getPhoneStatus()
          .then(apply)
          .catch(() => {});
      },
      pairingUrl ? POLL_PAIRING_MS : POLL_IDLE_MS,
    );
    // The countdown under the code.
    const second = pairingUrl ? setInterval(() => tick((n) => n + 1), 1000) : null;
    return () => {
      clearInterval(timer);
      if (second) clearInterval(second);
    };
  }, [loaded, pairingUrl, apply]);

  // Runs inside the dialog's exit transition: hide now, tell the bridge after.
  function closeCode(): void {
    dropped.current = status?.pairing?.url ?? null;
    codeShown.current = false;
    setStatus((s) => s && { ...s, pairing: null });
    void cancelPhonePairing()
      .then(apply)
      .catch(() => {});
  }

  async function run(label: string, action: () => Promise<PhoneStatus>): Promise<boolean> {
    if (busy) return false;
    setBusy(label);
    setError(null);
    try {
      apply(await action());
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  const left = pairing ? secondsLeft(pairing.expiresAt) : 0;
  const phones = [...(status?.phones ?? [])].sort(byRecency);
  const phoneList = useRef<HTMLDivElement>(null);
  // Cut the list at the top of the fifth row, whatever the rows' height.
  useLayoutEffect(() => {
    const list = phoneList.current;
    if (!list) return;
    const cut = (list.children[VISIBLE_PHONES] as HTMLElement | undefined)?.offsetTop ?? 0;
    list.style.maxHeight = cut > 0 ? `${cut}px` : "";
  }, [phones.length]);

  return (
    <>
      <SetSection title="Get the app">
        <SetRow
          name="GG Coder for iPhone"
          desc="In beta on TestFlight. iPhone only for now; scan the code with your iPhone's camera"
        >
          <Pill onClick={() => setGetAppCode(true)}>QR code</Pill>
          <LinkPill href={TESTFLIGHT_URL}>TestFlight</LinkPill>
        </SetRow>
        {getAppCode && (
          <Modal
            title="Get GG Coder for iPhone"
            className="phone-pair-modal"
            onClose={() => setGetAppCode(false)}
          >
            <PairingQr
              value={TESTFLIGHT_URL}
              label="TestFlight link. Scan it with your iPhone's camera"
            />
            <FormActions>
              <span className="phone-pair-left">Install TestFlight first, then scan</span>
              <ModalDismissButton onClick={() => setGetAppCode(false)}>Done</ModalDismissButton>
            </FormActions>
          </Modal>
        )}
      </SetSection>
      <SetSection title="Phone">
        <SetRow
          name="Link"
          desc={status?.online ? "Reachable from your phones" : "On while a phone is paired"}
          on={status?.online ?? false}
        >
          {status?.online ? (
            <Val glyph={"✓"} tone="ok">
              Online
            </Val>
          ) : (
            <Val>Off</Val>
          )}
        </SetRow>
        <SetRow name="Pair a phone" desc="Scan a code with GG Coder on your phone">
          <Pill
            primary
            disabled={busy !== null || pairing !== null}
            onClick={() => {
              dropped.current = null;
              void run("pair", startPhonePairing);
            }}
          >
            {busy === "pair" ? "Working…" : "Show code"}
          </Pill>
        </SetRow>
        {pairing && (
          <Modal title="Pair a phone" className="phone-pair-modal" onClose={closeCode}>
            <PairingQr value={pairing.url} />
            <FormActions>
              <span className="phone-pair-left">Expires in {clock(left)}</span>
              <ModalDismissButton onClick={closeCode}>Cancel</ModalDismissButton>
              <Pill
                onClick={() =>
                  void navigator.clipboard
                    .writeText(pairing.url)
                    .then(() => toast("Pairing link copied.", "success"))
                    .catch(() => toast("Couldn't copy the link.", "error"))
                }
              >
                Copy link
              </Pill>
            </FormActions>
          </Modal>
        )}
        {error && <SetNote tone="bad">{error}</SetNote>}
      </SetSection>
      {phones.length > 0 && (
        <SetSection title="Paired phones" count={String(phones.length)}>
          <div ref={phoneList} className="phone-list">
            {phones.map((p) => (
              <SetRow
                key={p.id}
                name={p.name}
                desc={`${platformName(p.platform)} · ${lastSeen(p)}`}
                on={p.connected}
              >
                {p.connected ? (
                  <Val glyph={"✓"} tone="ok">
                    Connected
                  </Val>
                ) : (
                  <Val>Not connected</Val>
                )}
                <Pill
                  disabled={busy !== null}
                  aria-label={`Unpair ${p.name}`}
                  onClick={() => void run(`unpair:${p.id}`, () => unpairPhone(p.id))}
                >
                  {busy === `unpair:${p.id}` ? "Unpairing…" : "Unpair"}
                </Pill>
              </SetRow>
            ))}
          </div>
        </SetSection>
      )}
    </>
  );
}
