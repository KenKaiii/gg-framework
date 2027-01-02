import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { createPortal } from "react-dom";
import { GeneralPage, type GeneralUpdates } from "./GeneralPage";
import { McpPage } from "./McpPage";
import { SettingsReadyProvider, useSettingsPageGate } from "./settings-ready";
import { toast } from "./toast";

type SettingsPage = React.ComponentType<{ headerSlot?: HTMLElement | null }>;

// Load only the requested page, without a Suspense fallback delaying its first read.
const LAZY_PAGES: Partial<Record<SettingsTabId, () => Promise<SettingsPage>>> = {
  about: async () => (await import("./AboutPage")).AboutPage,
  remote: async () => (await import("./RemotePage")).RemotePage,
  providers: async () => (await import("./LoginScreen")).LoginScreen,
};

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
        keywords:
          "appearance customize themes backgrounds wallpaper colors dark light auto sound chimes notifications banners previews alerts keep awake project folder disk access window",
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
        sub: "Use “Show in model picker” to hide models without signing out.",
        keywords:
          "sign in login api key anthropic claude code openai chatgpt gemini models local ollama update picker hugging face openrouter",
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
  const found = new Set(matchSettingsTabs(query).map((t) => t.id));
  const focusTab = found.has(tab) ? tab : found.values().next().value;
  const previousKey = horizontal ? "ArrowLeft" : "ArrowUp";
  const nextKey = horizontal ? "ArrowRight" : "ArrowDown";
  return (
    <nav className="side cs-side" aria-label="Settings">
      <div className="cs-top">
        <button type="button" className="ghost" aria-label="Back" title="Back" onClick={onBack}>
          <Icon name="back" />
          {!horizontal && <span>Back</span>}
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
                    tabIndex={t.id === focusTab ? 0 : -1}
                    data-dust="off"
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
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [pages, setPages] = useState<Partial<Record<SettingsTabId, SettingsPage | null>>>({});
  const gate = useSettingsPageGate(tab);
  const load = LAZY_PAGES[tab];
  const LazyPage = pages[tab];
  const loading = !!load && LazyPage === undefined;
  useEffect(() => {
    if (!load || !loading) return;
    // Cache by requested tab, even if the user has moved on before the import lands.
    void load().then(
      (page) => setPages((prev) => ({ ...prev, [tab]: page })),
      () => setPages((prev) => ({ ...prev, [tab]: null })),
    );
  }, [tab, load, loading]);

  const current = TABS.find((t) => t.id === tab) ?? TABS[0];

  const nav = <SettingsNav tab={tab} horizontal={!navSlot} onSelect={setTab} onBack={onClose} />;
  const waiting = loading || gate.waiting;

  return (
    <div className={`settings-screen${waiting ? " is-waiting" : ""}`}>
      {navSlot ? createPortal(nav, navSlot) : <div className="cs-inline-nav">{nav}</div>}
      <div
        className="settings-scroll cs-scroll"
        id={PANEL_ID}
        role="tabpanel"
        aria-busy={waiting}
        aria-labelledby={`settings-tab-${tab}`}
        key={tab}
      >
        <div className="cs-col" data-settings-page={tab}>
          <div className="cs-head" data-tauri-drag-region>
            <h1>{current?.label ?? "Settings"}</h1>
            {tab === "providers" && <div className="provider-heading" ref={setHeaderSlot} />}
          </div>
          <p className="cs-sub">{current?.sub}</p>
          <SettingsReadyProvider hold={gate.hold}>
            <div className="settings-page">
              {tab === "general" && (
                <GeneralPage
                  onSaved={() => toast("Project folder saved.", "success")}
                  updates={updates}
                />
              )}
              {tab === "mcp" && <McpPage />}
              {LazyPage && <LazyPage headerSlot={headerSlot} />}
              {LazyPage === null && (
                <div role="alert">
                  Couldn’t load this page.{" "}
                  <button
                    type="button"
                    className="cs-pill"
                    onClick={() => setPages((prev) => ({ ...prev, [tab]: undefined }))}
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>
          </SettingsReadyProvider>
        </div>
      </div>
    </div>
  );
}
