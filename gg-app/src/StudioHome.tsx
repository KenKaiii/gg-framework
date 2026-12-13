import { useMemo, useEffect, useState } from "react";
import type {
  PlayChannelState,
  PlayCritter,
  SubscriptionUsageProvider,
  modelSources,
} from "./agent";
import { dotLookFor } from "./CritterMark";
import { DotCritter } from "./DotCritter";
import { HomeLead } from "./HomeLead";
import { AsciiHero, HOME_PHRASES } from "./AsciiHero";
import type { UpdateInfo } from "./update";
import { CODE_GUIDE } from "./home-guide";
import { homeWork, homeActivity } from "./home-recents";
import type { StartMode } from "./IconRail";
import { LEAD_CRITTER } from "./play-skin";
import { StatusGlyph, STATUS_WORD } from "./StatusGlyph";
import { whenLabel } from "./time-marker";
import type { ModeRow, SidebarProject, SidebarSession } from "./useWindowSessions";
import { CHATGPT_USAGE_URL } from "./chat-error";
import { ProviderMark } from "./ProviderMark";
import { LinkPill, Pill } from "./settings-ui";
import { SolarIcon } from "./SolarIcon";
import { useSubscriptionUsage } from "./TitleUsageMeter";
import { fullResetLabel } from "./usage-display";
import "./StudioHome.css";

const choices: Record<StartMode, [string, PlayCritter]> = {
  play: ["Play", LEAD_CRITTER],
  code: ["Code", CODE_GUIDE],
  chat: ["Chat", { body: "round", ears: "round", eyes: "big", tint: "grey" }],
  goal: ["Goals", { body: "diamond", ears: "horn", eyes: "normal", tint: "grey" }],
  motion: ["Motion", { body: "gem", ears: "none", eyes: "close", tint: "grey" }],
};

type Sources = Awaited<ReturnType<typeof modelSources>>;
type Filter = keyof ReturnType<typeof homeActivity>;
const filters: Filter[] = ["Active today", "Working", "Needs you"];

function PlanUsage({ provider }: { provider: SubscriptionUsageProvider }): React.ReactElement {
  const { snapshot, now, pending, failed } = useSubscriptionUsage(provider);
  const name = provider === "anthropic" ? "Claude" : "Kimi";
  return (
    <div className="home-plan">
      <div className="home-provider">
        <ProviderMark provider={provider} size={17} />
        {name}
        {snapshot && (snapshot.stale || failed || pending) && <span>Last known</span>}
      </div>
      {snapshot?.windows.length ? (
        snapshot.windows.map((w) => {
          const percent = Math.min(100, Math.max(0, w.usedPercent));
          return (
            <div key={w.kind} className="home-limit">
              <span>{w.label}</span>
              <b>{Math.round(percent)}% used</b>
              <span className="home-reset">{fullResetLabel(w.resetsAt, now)}</span>
              <span
                className="home-gauge"
                role="meter"
                aria-label={`${name} ${w.label} usage`}
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <i
                  data-tone={percent >= 95 ? "full" : percent >= 80 ? "warn" : undefined}
                  style={{ width: `${percent}%` }}
                />
              </span>
            </div>
          );
        })
      ) : (
        <span>
          {pending
            ? "Checking usage…"
            : failed
              ? "Usage temporarily unavailable"
              : provider === "anthropic"
                ? "Claude reports usage after a request."
                : "No Kimi plan usage reported."}
        </span>
      )}
    </div>
  );
}

type UsageProps = {
  readonly sources: Sources | null;
  readonly onProviders: () => void;
  readonly onFolder?: () => void;
};
function UsageCard({ sources, onProviders, onFolder }: UsageProps): React.ReactElement {
  const providers = sources?.providers ?? [];
  const connected = sources?.local || providers.length > 0;
  const plans = providers.filter(
    (p) =>
      (p.value === "moonshot" && p.apiKeyVariants?.some((v) => v.kind === "plan" && v.connected)) ||
      ((p.value === "anthropic" || p.value === "openai") && p.connectedMethods?.includes("oauth")),
  );
  return (
    <section className="home-card home-usage" aria-label="Usage">
      <header>
        <h2>{onFolder ? "Projects folder" : plans.length ? "Plan usage" : "AI providers"}</h2>
        {connected && !onFolder && (
          <button
            type="button"
            aria-label="Manage AI providers"
            title="Manage AI providers"
            onClick={onProviders}
          >
            <SolarIcon name="gear" size={16} />
          </button>
        )}
      </header>
      {!sources ? (
        <span>Checking providers…</span>
      ) : onFolder ? (
        <>
          <span>Choose where GG should look for projects.</span>
          <Pill onClick={onFolder}>Choose folder</Pill>
        </>
      ) : !connected ? (
        <>
          <span>Connect a provider or a local model to start a session.</span>
          <Pill onClick={onProviders}>Connect AI</Pill>
        </>
      ) : plans.length ? (
        plans.map(({ value }) =>
          value === "openai" ? (
            <div key={value} className="home-provider">
              <ProviderMark provider={value} size={17} />
              ChatGPT<LinkPill href={CHATGPT_USAGE_URL}>Manage usage</LinkPill>
            </div>
          ) : (
            (value === "anthropic" || value === "moonshot") && (
              <PlanUsage key={value} provider={value} />
            )
          ),
        )
      ) : (
        <>
          {providers.map((p) => (
            <div key={p.value} className="home-provider">
              <ProviderMark provider={p.value} size={17} />
              {p.label}
              <span>Connected</span>
            </div>
          ))}
          {sources.local && (
            <div className="home-provider">
              <ProviderMark provider="local" size={17} />
              Local model<span>Connected</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function StudioHome({
  projects,
  modes,
  channels,
  onSession,
  onChannel,
  appUpdate,
  sources,
  onProviders,
  onFolder,
}: UsageProps & {
  readonly projects: readonly SidebarProject[];
  readonly modes: readonly ModeRow[];
  readonly channels?: readonly PlayChannelState[];
  readonly onSession: (session: SidebarSession, project: SidebarProject) => void;
  readonly onChannel: (channel: PlayChannelState) => void;
  readonly appUpdate: UpdateInfo;
}): React.ReactElement {
  const work = useMemo(
    () => homeWork(projects, modes, channels ?? []),
    [projects, modes, channels],
  );
  const [filter, setFilter] = useState<Filter | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 60_000);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, []);
  const groups = useMemo(() => homeActivity(work, now), [work, now]);
  const active = filter && groups[filter].length ? filter : null;
  return (
    <div className="studio-home">
      <AsciiHero phrases={HOME_PHRASES} heading="Welcome home" />
      <div className="home-content">
        <div className="home-cards">
          <section className="home-card home-activity" aria-label="Recent activity">
            <header>
              <h2>Recent activity</h2>
              <span>
                {new Date(now).toLocaleDateString(undefined, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
              </span>
            </header>
            <div className="home-totals">
              {filters.map((key) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={active === key}
                  disabled={!groups[key].length}
                  onClick={() => setFilter(active === key ? null : key)}
                >
                  <b>{groups[key].length}</b>
                  {key}
                </button>
              ))}
            </div>
          </section>
          <UsageCard sources={sources} onProviders={onProviders} onFolder={onFolder} />
        </div>
        <div className="home-updates">
          <HomeLead appUpdate={appUpdate} />
        </div>
        {active && (
          <section className="home-results" aria-label={active}>
            <header>
              <h2>{active}</h2>
              <button type="button" onClick={() => setFilter(null)}>
                Clear filter
              </button>
            </header>
            {groups[active].map((item) => {
              const [mode, face] = choices[item.mode];
              const critter =
                item.mode === "play"
                  ? item.channel.lead.critter
                  : item.mode === "code"
                    ? dotLookFor(item.row.project.path)
                    : face;
              const context = item.mode === "code" ? item.row.project.name : mode;
              const live = item.status !== "idle" && item.status !== "ok";
              return (
                <button
                  key={item.key}
                  type="button"
                  title={`${mode}: ${item.title}`}
                  onClick={() =>
                    item.mode === "play"
                      ? onChannel(item.channel)
                      : onSession(item.row.session, item.row.project)
                  }
                >
                  <DotCritter critter={critter} size={22} />
                  <span className="home-context">{context}</span>
                  <span className="home-title">{item.title}</span>
                  <span className="home-when">
                    {live ? (
                      <>
                        <StatusGlyph status={item.status} size={12} />
                        {STATUS_WORD[item.status]}
                      </>
                    ) : item.at ? (
                      whenLabel(item.at, now)
                    ) : (
                      item.mode !== "play" && item.row.session.when
                    )}
                  </span>
                </button>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
}
