import { lazy, Suspense, useCallback, useLayoutEffect, useEffect, useState } from "react";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { createPortal } from "react-dom";
import { getVersion } from "@tauri-apps/api/app";
import { GeneralPage, type GeneralUpdates } from "./GeneralPage";
import { LoginScreen } from "./LoginScreen";
import { McpPage } from "./McpPage";
import { SettingsReadyProvider, useSettingsPageGate } from "./settings-ready";
import { toast } from "./toast";

// The About page carries the whole changelog, so it loads on demand: it adds
// nothing to the app's start-up bundle and is only needed once it is opened.
const AboutPage = lazy(() =>
  import("./AboutPage").then((module) => ({ default: module.AboutPage })),
);
// Phone pairing carries a QR encoder; like About, it loads when opened.
const RemotePage = lazy(() =>
  import("./RemotePage").then((module) => ({ default: module.RemotePage })),
);

const LAZY_TABS: ReadonlySet<SettingsTabId> = new Set(["about", "remote"]);

export type SettingsTabId = "general" | "providers" | "remote" | "mcp" | "about";

interface Props {
  onClose: () => void;
  /** The tab to open on, e.g. AI Providers when Code needs a provider. */
  initialTab?: SettingsTabId;
  /**
   * Where the pages' list goes: the window's left column when the sidebar is
   * showing. Without one (a narrow window) it sits above the page.
   */
  navSlot?: HTMLElement | null;
  /** The window's app updater, for General's Check for updates. */
  updates?: GeneralUpdates;
}

interface SettingsTabDef {
  readonly id: SettingsTabId;
  readonly label: string;
  readonly icon: IconName;
  /** What the page is for, under its title. */
  readonly sub: string;
  /** Extra words the search matches. */
  readonly keywords: string;
}

/** The pages, in their groups, as in the mockup's Codex layout. */
const GROUPS: readonly (readonly [string, readonly SettingsTabDef[]])[] = [
  [
    "App",
    [
      {
        id: "general",
        label: "General",
        icon: "cog",
        sub: "How GG Coder looks and behaves",
        keywords: "appearance theme dark light sound keep awake project folder disk access window",
      },
      {
        id: "remote",
        label: "Phone",
        icon: "phone",
        sub: "Get GG Coder for iPhone and pair it with this computer",
        keywords: "phone mobile iphone ios app testflight download pair qr code remote",
      },
    ],
  ],
  [
    "Agent",
    [
      {
        id: "providers",
        label: "AI Providers",
        icon: "key",
        sub: "Sign in to the models your agent can use",
        keywords: "login api key anthropic openai gemini models local",
      },
      {
        id: "mcp",
        label: "MCP",
        icon: "puzzle",
        sub: "Extra tools your agent can use",
        keywords: "servers tools",
      },
    ],
  ],
  [
    "GG Coder",
    [
      {
        id: "about",
        label: "About",
        icon: "info",
        sub: "Made by Ken Kai",
        keywords: "version changelog releases credits",
      },
    ],
  ],
];
const TABS = GROUPS.flatMap(([, tabs]) => tabs);

/** Pure: the pages a search finds, by name or what's on them. */
function matchSettingsTabs(query: string): SettingsTabDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...TABS];
  return TABS.filter((t) => `${t.label} ${t.keywords} ${t.sub}`.toLowerCase().includes(q));
}

/** The pages' list: back, the title, search, and the grouped pages. */
function SettingsNav({
  tab,
  horizontal,
  onSelect,
  onBack,
}: {
  readonly tab: SettingsTabId;
  readonly horizontal: boolean;
  readonly onSelect: (id: SettingsTabId) => void;
  readonly onBack: () => void;
}): React.ReactElement {
  const [query, setQuery] = useState("");
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void getVersion()
      .then((v) => alive && setVersion(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const found = new Set(matchSettingsTabs(query).map((t) => t.id));
  const previousKey = horizontal ? "ArrowLeft" : "ArrowUp";
  const nextKey = horizontal ? "ArrowRight" : "ArrowDown";
  return (
    <nav className="side cs-side" aria-label="Settings">
      <div className="cs-top">
        <button type="button" className="ghost" aria-label="Back" title="Back" onClick={onBack}>
          <Icon name="back" />
        </button>
      </div>
      <div className="side-scroll">
        <h2 className="cs-title">Settings</h2>
        <label className="cs-search">
          <Icon name="find" />
          <input
            type="search"
            placeholder="Search"
            aria-label="Search settings"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              const first = TABS.find((t) => found.has(t.id));
              if (e.key === "Enter" && first) onSelect(first.id);
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              }
            }}
          />
        </label>
        <div
          role="tablist"
          aria-label="Settings sections"
          aria-orientation={horizontal ? "horizontal" : "vertical"}
        >
          {GROUPS.map(([group, tabs]) => {
            const shown = tabs.filter((t) => found.has(t.id));
            if (shown.length === 0) return null;
            return (
              <div key={group} className="cs-group">
                <div className="side-label">
                  <span>{group}</span>
                </div>
                {shown.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    id={`settings-tab-${t.id}`}
                    aria-selected={t.id === tab}
                    aria-controls={PANEL_ID}
                    tabIndex={t.id === tab ? 0 : -1}
                    className="side-row"
                    onClick={() => onSelect(t.id)}
                    onKeyDown={(e) => {
                      if (e.key !== nextKey && e.key !== previousKey) return;
                      e.preventDefault();
                      const list = TABS.filter((x) => found.has(x.id));
                      const at = list.findIndex((x) => x.id === t.id);
                      const next =
                        list[(at + (e.key === nextKey ? 1 : list.length - 1)) % list.length];
                      if (!next) return;
                      onSelect(next.id);
                      document.getElementById(`settings-tab-${next.id}`)?.focus();
                    }}
                  >
                    <Icon name={t.icon} />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            );
          })}
          {found.size === 0 && <p className="side-note">Nothing matches.</p>}
        </div>
      </div>
      {version && (
        <div className="side-foot">
          <span>{`GG Coder ${version}`}</span>
        </div>
      )}
    </nav>
  );
}

const PANEL_ID = "settings-panel";

/**
 * Settings, laid out like Codex's: the pages' list in the window's left
 * column, and each page a title, a line on what it's for, and sections of
 * hairline rows built from settings-ui.tsx.
 */
export function SettingsScreen({
  onClose,
  initialTab = "general",
  navSlot = null,
  updates,
}: Props): React.ReactElement {
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  // The first page rises in like the other screens' rows; later tab switches
  // crossfade, as in yaatuber's settings.
  const [switched, setSwitched] = useState(false);
  // Each page stays hidden until its first load lands (settings-ready.tsx).
  const gate = useSettingsPageGate(tab);
  // Lazy pages whose chunk has mounted. Each then keeps its own hold until its
  // first read lands (see AboutPage, RemotePage), so the screen's hold below
  // covers only the download.
  const [mountedChunks, setMountedChunks] = useState<ReadonlySet<SettingsTabId>>(new Set());
  const chunkMounted = useCallback(
    (id: SettingsTabId) => setMountedChunks((prev) => new Set(prev).add(id)),
    [],
  );
  const aboutChunkMounted = useCallback(() => chunkMounted("about"), [chunkMounted]);
  const remoteChunkMounted = useCallback(() => chunkMounted("remote"), [chunkMounted]);
  const { hold } = gate;
  useLayoutEffect(() => {
    if (!LAZY_TABS.has(tab) || mountedChunks.has(tab)) return;
    // From opening a lazy page until its chunk arrives, so the tab never paints
    // empty and then fills in.
    return hold();
  }, [tab, mountedChunks, hold]);

  const current = TABS.find((t) => t.id === tab) ?? TABS[0];

  function selectTab(id: SettingsTabId): void {
    setSwitched(true);
    setTab(id);
  }

  const nav = <SettingsNav tab={tab} horizontal={!navSlot} onSelect={selectTab} onBack={onClose} />;

  return (
    <div className={`settings-screen${gate.waiting ? " is-waiting" : ""}`}>
      {navSlot ? createPortal(nav, navSlot) : <div className="cs-inline-nav">{nav}</div>}
      <div
        className="settings-scroll cs-scroll"
        id={PANEL_ID}
        role="tabpanel"
        aria-labelledby={`settings-tab-${tab}`}
        key={tab}
      >
        <div className="cs-col">
          <div className="cs-head" data-tauri-drag-region>
            <h1>{current?.label ?? "Settings"}</h1>
          </div>
          <p className="cs-sub">{current?.sub}</p>
          <SettingsReadyProvider hold={gate.hold}>
            <div className={`settings-page ${switched ? "is-switching" : "is-entering"}`}>
              {tab === "general" && (
                <GeneralPage
                  onSaved={() => toast("Project folder saved.", "success")}
                  updates={updates}
                />
              )}
              {tab === "providers" && <LoginScreen />}
              {tab === "remote" && (
                <Suspense fallback={null}>
                  <RemotePage />
                  <ChunkMounted onMounted={remoteChunkMounted} />
                </Suspense>
              )}
              {tab === "mcp" && <McpPage />}
              {tab === "about" && (
                <Suspense fallback={null}>
                  <AboutPage />
                  <ChunkMounted onMounted={aboutChunkMounted} />
                </Suspense>
              )}
            </div>
          </SettingsReadyProvider>
        </div>
      </div>
    </div>
  );
}

/** Reports that the lazy page rendered just before it has mounted. */
function ChunkMounted({ onMounted }: { onMounted: () => void }): null {
  // A lazy sibling suspends the whole boundary until it arrives, so this
  // effect only ever runs once that page is in.
  useLayoutEffect(() => onMounted(), [onMounted]);
  return null;
}
