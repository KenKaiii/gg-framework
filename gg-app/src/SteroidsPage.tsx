import { useEffect, useState } from "react";
import { useSettingsPageReady } from "./settings-ready";
import { LinkPill, Pill, SetRow, SetSection, Val } from "./settings-ui";
import { getSteroidsStatus, installSteroids, onSteroidsChange, type SteroidsStatus } from "./agent";
import { toast } from "./toast";
import { RowsSkeleton } from "./Skeleton";

interface Props {
  status: SteroidsStatus | null;
  onStatus: (status: SteroidsStatus) => void;
}

const README_URL = "https://github.com/KenKaiii/agent-steroids#readme";

function fmt(n: number): string {
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

/** "v0.3.2 · 514 repos · 605k files · 2.0 GB on disk": what's indexed and what it costs on disk. */
function corpusSummary(status: SteroidsStatus): string {
  return [
    `v${status.version}`,
    `${status.repos} repos`,
    `${fmt(status.documents ?? 0)} files`,
    // The CLI prints "2.0GB"; space the unit like the rest of the app.
    status.diskSize && `${status.diskSize.replace(/^([\d.]+)\s*/, "$1 ")} on disk`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Settings → Steroids: a local corpus of real repos the agent reads before it
 * writes. Shows the install and corpus state, and installs the `steroids`
 * binary (verified release download, see core/steroids.ts) when it's missing.
 */
export function SteroidsPage({ status, onStatus }: Props): React.ReactElement {
  const [installing, setInstalling] = useState(false);
  useSettingsPageReady(status !== null);

  // Re-probe on open so a `cargo install` done in a terminal shows up without
  // an app restart; follow installs finished by any other window.
  useEffect(() => {
    void getSteroidsStatus().then(onStatus);
    return onSteroidsChange(onStatus);
  }, [onStatus]);

  async function install(): Promise<void> {
    if (installing) return;
    setInstalling(true);
    try {
      const next = await installSteroids();
      onStatus(next);
      toast(`Steroids ${next.version ?? ""} installed.`, "success");
    } catch (e) {
      toast(`Install failed: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setInstalling(false);
    }
  }

  return (
    <SetSection title="Corpus">
      {!status ? (
        <RowsSkeleton rows={2} lead={false} label="Checking Steroids…" />
      ) : status.connected ? (
        <SetRow name="Status" desc={corpusSummary(status)} on>
          <Val glyph={"✓"} tone="ok">
            Connected
          </Val>
        </SetRow>
      ) : !status.installed ? (
        <SetRow name="Status" desc="Free, offline, no limits">
          <Val>Not installed</Val>
          <Pill primary disabled={installing} onClick={() => void install()}>
            {installing ? "Installing…" : "Install Steroids"}
          </Pill>
        </SetRow>
      ) : status.error ? (
        <SetRow name="Status" desc={status.error}>
          <Val glyph={"×"} tone="bad">
            Broken
          </Val>
        </SetRow>
      ) : (
        <SetRow name="Status" desc="Installed, with no repos yet">
          <Val glyph="?" tone="ask">
            Empty corpus
          </Val>
        </SetRow>
      )}
      <SetRow
        name="Add repos"
        desc={"Ask the agent: “curate a Steroids corpus for this project”"}
      />
      <SetRow name="How it works" desc="What Steroids reads and when">
        <LinkPill href={README_URL}>Read the README</LinkPill>
      </SetRow>
    </SetSection>
  );
}
