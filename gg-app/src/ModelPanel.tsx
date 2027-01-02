import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useAnimatedHeight } from "./animated-height";
import { useScrollEdges } from "./popover";
import { ReasoningSlider } from "./ReasoningSlider";
import { Icon } from "./Icon";
import { RESTORE_PROVIDERS, useVisibleModels } from "./provider-visibility";
import { ProviderMark } from "./ProviderMark";
import { toggleModelFavorite, useModelFavorites } from "./model-favorites";
import { authStatus, openUrl, setThinkingLevel, type AgentState, type ModelOption } from "./agent";
import { CHATGPT_USAGE_URL } from "./chat-error";
import { PanelHead } from "./DeckPanelHead";
import { droppedBrand, modelDisplayName, modelShortName, shortModelName } from "./model-name";
import { searchModels } from "./model-search";
import { groupByProvider, modelSourceLabel } from "./provider-labels";
import { RowsSkeleton } from "./Skeleton";

/** Who the picker is choosing for: GG itself, or its second agent. */
export type ModelTarget = "gg" | "second";

export interface SecondAgent {
  /** "Ken" in a code window, "Critters" in a Goal. */
  name: string;
  /** Whose model the second agent follows when unpinned ("GG", "GG Goals"). */
  followLabel: string;
  /** The second agent's current model (its pin, or the one it follows). */
  model: string;
  /** True while it follows GG's model rather than a pin of its own. */
  following: boolean;
  disabled: boolean;
  onSelect: (modelId: string | null) => void;
}

const FOLLOW_ID = "__follow__";
/** The provider strip's first tab: starred models from every provider. */
const FAVORITES_TAB = "__favorites__";

interface Option {
  id: string;
  name: string;
  /** Group heading shown with flat (search) results. */
  provider: string;
  /** Provider id and local server, for the row's logo. */
  providerId?: string;
  endpoint?: string;
  disabled: boolean;
  hint?: string;
  /** Picking this model spends real money (Claude fast mode). */
  paid?: boolean;
  /** What it bills, shown in the confirmation before it's switched to. */
  billingDetail?: string;
  /** The model sessions go back to when this paid one is not carried over. */
  standardName?: string;
  contextWindow?: number;
}

function contextLabel(tokens: number | undefined): string {
  if (!tokens) return "";
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  return `${Math.round(tokens / 1000)}K`;
}

/** Marks the matched words of `name` for the search results. */
function Highlighted({ name, query }: { name: string; query: string }): React.ReactElement {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = name.toLowerCase();
  const marks = new Array<boolean>(name.length).fill(false);
  for (const word of words) {
    const at = lower.indexOf(word);
    if (at >= 0) for (let i = at; i < at + word.length; i++) marks[i] = true;
  }
  const parts: { text: string; mark: boolean }[] = [];
  for (let i = 0; i < name.length; i++) {
    const mark = marks[i] ?? false;
    const last = parts[parts.length - 1];
    if (last && last.mark === mark) last.text += name[i];
    else parts.push({ text: name[i] ?? "", mark });
  }
  return <>{parts.map((part, i) => (part.mark ? <mark key={i}>{part.text}</mark> : part.text))}</>;
}

/**
 * The deck's model picker: a search field over every model GG can run, grouped
 * by provider, with a switch between GG and its second agent (Ken, or a Goal's
 * critters) and GG's Reasoning slider at the foot. `compact` is the floating
 * popover's form: it opens folded to the current model and Reasoning, and
 * unfolds to the tabs, search and list on a click, an arrow key or typing.
 */
export function ModelPanel({
  state,
  models,
  modelsFailed,
  running,
  onSelectModel,
  second,
  onClose,
  compact = false,
  sendNext,
}: {
  state: AgentState | null;
  models: readonly ModelOption[];
  modelsFailed: boolean;
  running: boolean;
  onSelectModel: (modelId: string, options?: { confirmPaid?: boolean }) => void;
  second: SecondAgent | null;
  onClose: () => void;
  compact?: boolean;
  sendNext?: { model?: string; clear?: () => void };
}): React.ReactElement {
  const [target, setTarget] = useState<ModelTarget>("gg");
  const [query, setQuery] = useState("");
  // The provider strip's choice; null rests on the current model's provider.
  const [tab, setTab] = useState<string | null>(null);
  const favorites = useModelFavorites();
  // null: rest on the current model; a number once the user moves or types.
  const [active, setActive] = useState<number | null>(null);
  const [thinkingError, setThinkingError] = useState<string | null>(null);
  // A real-money model waiting on the user's explicit yes. Picking it never
  // switches by itself: the panel asks first, with Cancel as the default.
  const [pendingPaid, setPendingPaid] = useState<Option | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  // Compact opens folded: the current model and Reasoning, nothing to scroll.
  const [expanded, setExpanded] = useState(!compact || !!sendNext);
  const captureHeight = useAnimatedHeight(rootRef, expanded);
  const onListScroll = useScrollEdges(listRef, compact && expanded);

  // OpenAI asks apps to say when requests use the ChatGPT plan, with a link
  // to manage that usage. Read once per open from the native auth status.
  const [chatgptPlan, setChatgptPlan] = useState(false);
  const onOpenAI = state?.provider === "openai";
  useEffect(() => {
    if (!onOpenAI) {
      setChatgptPlan(false);
      return;
    }
    let live = true;
    void authStatus().then((providers) => {
      if (live)
        setChatgptPlan(providers.find((p) => p.value === "openai")?.activeMethod === "oauth");
    });
    return () => {
      live = false;
    };
  }, [onOpenAI]);

  const forSecond = target === "second" && second !== null;
  const currentId = forSecond ? second.model : (sendNext?.model ?? state?.model ?? "");
  const locked = forSecond ? second.disabled : running && !sendNext;

  const visible = useVisibleModels(models);
  const allHidden = models.length > 0 && !visible.length;
  useEffect(() => {
    if (pendingPaid && !visible.some((m) => m.id === pendingPaid.id)) setPendingPaid(null);
  }, [visible, pendingPaid]);
  const tabs = useMemo(() => groupByProvider(visible), [visible]);
  const starred = useMemo(
    () => visible.filter((model) => favorites.includes(model.id)),
    [visible, favorites],
  );
  const restingTab =
    tabs.find((group) => group.models.some((model) => model.id === currentId))?.key ??
    tabs[0]?.key ??
    null;
  const shownTab =
    tab === FAVORITES_TAB && starred.length > 0
      ? FAVORITES_TAB
      : tabs.some((group) => group.key === tab)
        ? tab
        : restingTab;

  const groups = useMemo(() => {
    const out: { label: string; options: Option[] }[] = [];
    if (forSecond && !query.trim()) {
      out.push({
        label: second.name,
        options: [
          {
            id: FOLLOW_ID,
            name: `Follow ${second.followLabel}`,
            provider: "",
            disabled: false,
            hint: modelDisplayName(models, state?.model),
          },
        ],
      });
    }
    // A search looks across every provider; otherwise the list is the chosen tab.
    const listed = query.trim()
      ? searchModels(visible, query)
      : shownTab === FAVORITES_TAB
        ? [{ key: FAVORITES_TAB, provider: "", label: "Favourites", models: starred }]
        : tabs.filter((group) => group.key === shownTab);
    for (const group of listed) {
      out.push({
        label: group.label,
        options: group.models.map((model) => {
          // Ken and Goal workers run unwatched in the background, so a model
          // that spends real money is main-chat only (the sidecar enforces it).
          const paidForSecond = forSecond && model.billing?.paid === true;
          return {
            id: model.id,
            name: model.name,
            provider: modelSourceLabel(model),
            providerId: model.provider,
            endpoint: model.endpoint,
            disabled: model.supportsTools === false || paidForSecond || Boolean(model.unavailable),
            // Fast modes change what the user pays, so the row says so up front.
            // A model the user's plan or keys can't run says why, rather than
            // failing after it is picked.
            hint:
              model.unavailable ??
              (model.supportsTools === false
                ? "no tool calling"
                : paidForSecond
                  ? "main chat only"
                  : model.billing?.label),
            paid: model.billing?.paid,
            billingDetail: model.billing?.detail,
            standardName: model.billing?.standardModel
              ? modelDisplayName(models, model.billing.standardModel)
              : undefined,
            contextWindow: model.contextWindow,
          };
        }),
      });
    }
    return out;
  }, [forSecond, models, visible, query, second, state?.model, shownTab, starred, tabs]);

  const flat = useMemo(() => groups.flatMap((group) => group.options), [groups]);
  const searching = query.trim() !== "";
  const selectedIndex = flat.findIndex((option) =>
    option.id === FOLLOW_ID ? Boolean(second?.following) : option.id === currentId,
  );
  const activeIndex = Math.min(active ?? Math.max(0, selectedIndex), Math.max(0, flat.length - 1));

  useEffect(() => {
    (expanded ? inputRef.current : currentRef.current)?.focus({ preventScroll: true });
  }, [expanded]);

  function expand(seed = ""): void {
    captureHeight();
    setQuery(seed);
    setActive(seed ? 0 : null);
    setExpanded(true);
  }

  function fold(): void {
    captureHeight();
    setQuery("");
    setActive(null);
    setTab(null);
    setExpanded(false);
  }

  // Folded, an arrow key or a typed letter unfolds the list (the letter seeds
  // the search). The slider keeps its own arrow keys.
  function onFoldedKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (expanded || pendingPaid) return;
    const target = event.target as HTMLElement;
    if (target.closest("[role='slider'], input, textarea")) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      expand();
    } else if (
      event.key.length === 1 &&
      event.key !== " " &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      event.preventDefault();
      expand(event.key);
    }
  }

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, groups]);

  function choose(option: Option | undefined): void {
    if (!option || option.disabled || locked) return;
    if (!forSecond && option.paid && (sendNext || option.id !== currentId)) {
      setPendingPaid(option);
      return;
    }
    if (forSecond) second.onSelect(option.id === FOLLOW_ID ? null : option.id);
    else onSelectModel(option.id);
    onClose();
  }

  function confirmPaid(option: Option): void {
    setPendingPaid(null);
    if (locked) return;
    onSelectModel(option.id, { confirmPaid: true });
    onClose();
  }

  function pickTab(key: string): void {
    setTab(key);
    setQuery("");
    setActive(null);
    inputRef.current?.focus({ preventScroll: true });
  }

  function cancelPaid(): void {
    setPendingPaid(null);
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (flat.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((activeIndex + step + flat.length) % flat.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(flat[activeIndex]);
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "d") {
      event.preventDefault();
      const option = flat[activeIndex];
      if (option && option.id !== FOLLOW_ID) toggleModelFavorite(option.id);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (query) setQuery("");
      else if (compact && !sendNext) fold();
      else onClose();
    }
  }

  const levels = state?.supportedThinkingLevels ?? [];
  const level = state?.thinkingLevel ?? null;
  // The chosen model's cost note stays visible while the picker is open.
  const currentModel = models.find((model) => model.id === currentId);
  const currentBilling = currentModel?.billing;
  const showList = expanded && pendingPaid === null;
  let index = 0;

  return (
    <div
      ref={rootRef}
      className="deck-panel model-panel"
      data-compact={compact || undefined}
      data-expanded={expanded || undefined}
      onKeyDown={onFoldedKeyDown}
    >
      {!compact && <PanelHead title="Model" onClose={onClose} />}
      {sendNext && !pendingPaid && (
        <div className="deck-prow">
          <p className="deck-note">
            <strong>Send next:</strong> Change the model for one turn only.
          </p>
          {sendNext.clear && (
            <button type="button" className="key key-sm" onClick={sendNext.clear}>
              Use session model
            </button>
          )}
        </div>
      )}
      {second && (
        <div className="deck-prow model-head">
          {
            <div className="key-group" role="radiogroup" aria-label="Choose a model for">
              <button
                type="button"
                className="key key-sm target-key"
                data-dust="off"
                role="radio"
                aria-checked={target === "gg"}
                onClick={() => {
                  setTarget("gg");
                  setActive(null);
                }}
              >
                GG
                <span className="well trunc">{modelShortName(models, state?.model)}</span>
              </button>
              <button
                type="button"
                className="key key-sm target-key"
                data-dust="off"
                role="radio"
                aria-checked={target === "second"}
                title={
                  second.following
                    ? `${second.name} follows ${second.followLabel}'s model`
                    : `${second.name} is pinned to ${modelDisplayName(models, second.model)}`
                }
                onClick={() => {
                  setTarget("second");
                  setActive(null);
                }}
              >
                {second.name}
                <span className="well trunc">
                  {second.following
                    ? `= ${second.followLabel}`
                    : modelShortName(models, second.model)}
                </span>
              </button>
            </div>
          }
        </div>
      )}
      {!expanded && (
        <button
          ref={currentRef}
          type="button"
          className="model-current"
          data-pop-focus=""
          aria-expanded="false"
          aria-label={`${
            forSecond && second.following
              ? `Follow ${second.followLabel}, ${modelDisplayName(models, currentId)}`
              : modelDisplayName(models, currentId)
          }. Show all models`}
          onClick={() => expand()}
        >
          <span className="opt-mark" aria-hidden="true">
            {currentModel && (
              <ProviderMark provider={currentModel.provider} endpoint={currentModel.endpoint} />
            )}
          </span>
          <span className="opt-name trunc">
            {forSecond && second.following
              ? `Follow ${second.followLabel}`
              : modelShortName(models, currentId) || "Choose a model"}
          </span>
          <span className="opt-end">{contextLabel(currentModel?.contextWindow)}</span>
          <Icon name="chev" size={14} />
        </button>
      )}
      {pendingPaid && (
        <PaidConfirm
          option={pendingPaid}
          oneTurn={!!sendNext}
          onConfirm={() => confirmPaid(pendingPaid)}
          onCancel={cancelPaid}
        />
      )}
      {chatgptPlan && !forSecond && !pendingPaid && (
        <p className="deck-note">
          Using ChatGPT plan ·{" "}
          <a
            href={CHATGPT_USAGE_URL}
            onClick={(e) => {
              e.preventDefault();
              void openUrl(CHATGPT_USAGE_URL);
            }}
          >
            Manage usage
          </a>
        </p>
      )}
      {currentBilling && !pendingPaid && !sendNext && (
        <p className="deck-note" data-paid={currentBilling.paid || undefined}>
          {currentBilling.detail}
        </p>
      )}
      {locked && (
        <p className="deck-note">
          Can't switch models while the agent is working. Stop it or wait.
        </p>
      )}
      {showList && tabs.length > 0 && (
        <div className="model-tabs" role="tablist" aria-label="Providers">
          {starred.length > 0 && (
            <button
              type="button"
              className="model-tab"
              role="tab"
              aria-selected={!searching && shownTab === FAVORITES_TAB}
              aria-controls={listId}
              aria-label="Favourites"
              title="Favourites"
              onClick={() => pickTab(FAVORITES_TAB)}
            >
              <Icon name="star" size={16} />
            </button>
          )}
          {tabs.map((group) => (
            <button
              key={group.key}
              type="button"
              className="model-tab"
              role="tab"
              aria-selected={!searching && shownTab === group.key}
              aria-controls={listId}
              aria-label={group.label}
              title={group.label}
              onClick={() => pickTab(group.key)}
            >
              {/* Plain until chosen; the chosen provider wears its colours. */}
              <ProviderMark
                provider={group.provider}
                endpoint={group.models[0]?.endpoint}
                size={16}
                tone={!searching && shownTab === group.key ? "color" : "plain"}
              />
            </button>
          ))}
        </div>
      )}
      {showList && allHidden && (
        <p className="deck-note" role="status">
          {RESTORE_PROVIDERS}
        </p>
      )}
      {showList && !allHidden && (
        <label className="deck-field model-search">
          <Icon name="search" size={15} />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={flat.length ? `${listId}-${activeIndex}` : undefined}
            aria-label="Search models"
            autoComplete="off"
            spellCheck={false}
            placeholder={`Search ${visible.length} models`}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
        </label>
      )}
      {expanded &&
        models.length === 0 &&
        (modelsFailed ? (
          <p className="deck-note">
            Couldn&apos;t load models from the agent. Reopen the project to try again.
          </p>
        ) : (
          <RowsSkeleton rows={4} label="Loading models…" />
        ))}
      {showList && (
        <div
          ref={listRef}
          id={listId}
          className={compact ? "deck-list model-list pop-scroll" : "deck-list model-list"}
          role="listbox"
          aria-label={
            sendNext ? "Send next model" : forSecond ? `${second.name}'s model` : "GG's model"
          }
          onScroll={compact ? onListScroll : undefined}
        >
          {groups.map((group) =>
            group.options.length === 0 ? null : (
              <div key={group.label} role="group" aria-label={group.label}>
                <div className="deck-group" aria-hidden="true">
                  {group.label}
                  {!searching && <span className="deck-count">{group.options.length}</span>}
                </div>
                {group.options.map((option) => {
                  const i = index++;
                  const current = i === selectedIndex;
                  const starredRow = favorites.includes(option.id);
                  return (
                    <div
                      key={`${group.label}:${option.id}`}
                      id={`${listId}-${i}`}
                      data-index={i}
                      className="deck-option"
                      role="option"
                      aria-selected={i === activeIndex}
                      aria-disabled={option.disabled || locked || undefined}
                      aria-current={current || undefined}
                      onMouseMove={() => setActive(i)}
                      onClick={() => choose(option)}
                    >
                      <span className="opt-mark" aria-hidden="true">
                        {option.providerId && (
                          <ProviderMark provider={option.providerId} endpoint={option.endpoint} />
                        )}
                      </span>
                      <span className="opt-name">
                        {/* The logo says whose it is; screen readers still hear the brand. */}
                        {droppedBrand(option.name) && (
                          <>
                            <span className="sr-only">{droppedBrand(option.name)}</span>{" "}
                          </>
                        )}
                        <Highlighted name={shortModelName(option.name)} query={query} />
                      </span>
                      {/* Always present so the context size keeps to the right edge. */}
                      <span className="opt-sub" data-paid={option.paid || undefined}>
                        {searching || option.hint ? (option.hint ?? option.provider) : ""}
                      </span>
                      <span className="opt-end">{contextLabel(option.contextWindow)}</span>
                      {current && <Icon name="check" size={12} />}
                      {/* Pointer only: inside an option it can't be a button. ⌘D / Ctrl+D stars from the keyboard. */}
                      <span
                        className="opt-star"
                        aria-hidden="true"
                        data-on={starredRow || undefined}
                        title={starredRow ? "Unstar (⌘D)" : "Star (⌘D)"}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (option.id !== FOLLOW_ID) toggleModelFavorite(option.id);
                        }}
                      >
                        {option.id !== FOLLOW_ID && (
                          <Icon name={starredRow ? "star-filled" : "star"} size={14} />
                        )}
                      </span>
                      {starredRow && <span className="sr-only">, starred</span>}
                    </div>
                  );
                })}
              </div>
            ),
          )}
          {searching && !allHidden && flat.length === 0 && (
            <p className="deck-note">
              No model matches &ldquo;{query}&rdquo;. Try a provider name, like &ldquo;grok&rdquo;.
            </p>
          )}
        </div>
      )}
      {!sendNext && !forSecond && currentModel && levels.length > 0 && pendingPaid === null && (
        <ReasoningSlider
          key={currentId}
          allowOff={!currentModel.requiresThinking}
          levels={levels}
          level={level}
          locked={running}
          onChange={(choice) => {
            setThinkingError(null);
            return setThinkingLevel(choice).catch((reason: unknown) => {
              setThinkingError(reason instanceof Error ? reason.message : String(reason));
              throw reason;
            });
          }}
        />
      )}
      {thinkingError && !forSecond && (
        <p className="deck-note" role="alert">
          Couldn't change thinking: {thinkingError}
        </p>
      )}
    </div>
  );
}

/**
 * The explicit "this spends real money" step before switching to a paid model.
 * Inline, not a modal: it replaces the list until the user answers, keeps
 * Cancel focused so Enter never pays by accident, and Escape backs out.
 */
function PaidConfirm({
  oneTurn,
  option,
  onConfirm,
  onCancel,
}: {
  oneTurn: boolean;
  option: Option;
  onConfirm: () => void;
  onCancel: () => void;
}): React.ReactElement {
  const titleId = useId();
  return (
    <div
      className="paid-confirm"
      role="group"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <p className="deck-note" data-paid>
        <strong id={titleId}>{option.name} spends real money.</strong> {option.billingDetail}
      </p>
      <p className="deck-note">
        {oneTurn ? (
          "Only this queued turn uses your selection. It won’t change the session model."
        ) : (
          <>
            It stays on for this session only. New sessions, restarts and new windows go back to{" "}
            {option.standardName || "a standard model"}, and Ken and helper agents never use it.
          </>
        )}
      </p>
      <div className="deck-prow">
        <span className="deck-spacer" />
        <div className="key-group">
          {/* Cancel takes focus: the safe answer is the default one. */}
          <button type="button" className="key key-sm" autoFocus onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="key key-sm paid-confirm-yes" onClick={onConfirm}>
            Use it and pay
          </button>
        </div>
      </div>
    </div>
  );
}
