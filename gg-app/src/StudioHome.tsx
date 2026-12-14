import type { modelSources } from "./agent";
import { HomeLead } from "./HomeLead";
import { AsciiHero, HOME_PHRASES } from "./AsciiHero";
import type { UpdateInfo } from "./update";
import { Pill } from "./settings-ui";
import "./StudioHome.css";

type Sources = Awaited<ReturnType<typeof modelSources>>;

type UsageProps = {
  readonly sources: Sources | null;
  readonly onProviders: () => void;
  readonly onFolder?: () => void;
};
/** What Home still needs before work can start: a projects folder, then an AI provider. */
function SetupCard({ sources, onProviders, onFolder }: UsageProps): React.ReactElement | null {
  const connected = sources !== null && (sources.local || sources.providers.length > 0);
  if (!onFolder && (sources === null || connected)) return null;
  return (
    <section className="home-card home-usage" aria-label="Setup">
      <header>
        <h2>{onFolder ? "Projects folder" : "AI providers"}</h2>
      </header>
      {onFolder ? (
        <>
          <span>Choose where GG should look for projects.</span>
          <Pill onClick={onFolder}>Choose folder</Pill>
        </>
      ) : (
        <>
          <span>Connect a provider or a local model to start a session.</span>
          <Pill onClick={onProviders}>Connect AI</Pill>
        </>
      )}
    </section>
  );
}

export function StudioHome({
  appUpdate,
  sources,
  onProviders,
  onFolder,
}: UsageProps & { readonly appUpdate: UpdateInfo }): React.ReactElement {
  return (
    <div className="studio-home">
      <AsciiHero phrases={HOME_PHRASES} heading="Welcome home" />
      <div className="home-content">
        <SetupCard sources={sources} onProviders={onProviders} onFolder={onFolder} />
        <div className="home-updates">
          <HomeLead appUpdate={appUpdate} />
        </div>
      </div>
    </div>
  );
}
