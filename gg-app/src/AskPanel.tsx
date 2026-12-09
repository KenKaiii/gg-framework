import { useEffect, useState } from "react";
import { Badge } from "./Badge";
import { SolarIcon } from "./SolarIcon";
import { askValueOf } from "./ask-flow";
import type { AskUserPrompt } from "./ask-user";

/** `.ask-panel.leaving`'s fade: equal to `--dur-exit` in App.css; scripts/motion-tokens.test.mjs enforces it. */
const EXIT_MS = 120;

export interface AskPanelProps {
  prompt: AskUserPrompt;
  /** 0-based: the question on screen. */
  page: number;
  picks: readonly string[];
  deferred?: boolean;
  kenLeft?: string;
  onPick: (value: string) => void;
  onClose: () => void;
  /** Esc would close the question right now (page 1, nothing picked or typed). */
  closesOnEsc: boolean;
}

/**
 * Keeps the last open question on screen for its exit fade after it closes.
 * `T` is whatever the panel needs to draw that question.
 */
export function useAskPresence<T>(ask: T | null): { shown: T | null; leaving: boolean } {
  const [last, setLast] = useState<T | null>(ask);
  if (ask !== null && ask !== last) setLast(ask);
  const open = ask !== null;
  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => setLast(null), EXIT_MS);
    return () => clearTimeout(timer);
  }, [open]);
  if (ask !== null) return { shown: ask, leaving: false };
  return { shown: last, leaving: last !== null };
}

/** The open `ask_user` question, drawn at the top of the message box. */
export function AskPanel({
  prompt,
  page,
  picks,
  deferred,
  kenLeft,
  onPick,
  onClose,
  closesOnEsc,
  leaving = false,
}: AskPanelProps & { leaving?: boolean }): React.ReactElement | null {
  const total = prompt.questions.length;
  const question = prompt.questions[Math.min(page, total - 1)];
  if (!question) return null;
  const multi = question.kind === "multi";
  const options = question.options ?? [];
  return (
    <div
      className={`ask-panel${leaving ? " leaving" : ""}`}
      role="group"
      aria-label="GG Coder needs your answer"
      data-ask-prompt={prompt.id}
      inert={leaving}
    >
      <div className="ask-panel-head">
        <span className="ask-panel-label">Question</span>
        {total > 1 && (
          <Badge className="ask-panel-page" title={`Question ${page + 1} of ${total}`}>
            {page + 1}/{total}
          </Badge>
        )}
        <button
          type="button"
          className="ask-panel-close"
          data-dust=""
          aria-label="Close without answering"
          title={closesOnEsc ? "Close without answering · Esc" : "Close without answering"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
        >
          <SolarIcon name="close" size={14} />
        </button>
      </div>
      {/* Keyed per page, so each question fades in on its own. */}
      <div className="ask-panel-body" key={`${prompt.id}:${page}`}>
        {deferred && (
          <p className="ask-deferred-note" role="status">
            Agent continued with its best guess — your answer will still be sent
          </p>
        )}
        {kenLeft !== undefined && (
          <p className="ask-ken-note" role="status">
            {kenLeft ? `Ken left this one for you: ${kenLeft}` : "Ken left this one for you."}
          </p>
        )}
        <p className="ask-panel-q">{question.question}</p>
        {question.detail && <p className="ask-panel-detail">{question.detail}</p>}
        {multi && <p className="ask-panel-detail">Select one or more options.</p>}
        {options.length > 0 && (
          <div
            className="ask-panel-options"
            role={multi ? "group" : "radiogroup"}
            aria-label={question.question}
          >
            {options.map((option, i) => {
              const value = askValueOf(option);
              const on = picks.includes(value);
              return (
                <button
                  key={`${i}:${option.label}`}
                  type="button"
                  role={multi ? "checkbox" : "radio"}
                  aria-checked={on}
                  className={`ask-panel-option${on ? " is-on" : ""}`}
                  data-dust=""
                  // Keep the caret in the message box, so Enter still submits.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPick(value)}
                >
                  <span className="ask-panel-key" aria-hidden="true">
                    {i < 9 ? i + 1 : ""}
                  </span>
                  <span className="ask-panel-text">
                    <span className="ask-panel-option-label">{option.label}</span>
                    {option.hint && <span className="ask-panel-hint">{option.hint}</span>}
                  </span>
                  {option.recommended && (
                    <Badge className="ask-panel-recommended">Recommended</Badge>
                  )}
                  <span className="ask-panel-check" aria-hidden="true">
                    {on && <SolarIcon name="check" size={14} />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
