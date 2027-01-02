// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { ComposerAsk, ComposerProps } from "./Composer";
import type { AskQuestion } from "./ask-user";

const choice: AskQuestion = {
  id: "db",
  question: "Which database?",
  kind: "choice",
  options: [{ label: "Postgres", value: "pg" }, { label: "SQLite" }],
};
const closed: AskQuestion = { ...choice, id: "closed", allowOther: false };

// The working beam reads the colour scheme, and jsdom has no matchMedia.
vi.stubGlobal("matchMedia", (media: string) => ({
  matches: false,
  media,
  addEventListener: () => {},
  removeEventListener: () => {},
}));
mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { Composer } = await import("./Composer");

const noop = (): void => {};
function props(over: Partial<ComposerProps>): ComposerProps {
  return {
    workspaceMode: "code",
    composerRef: createRef(),
    isFileDragOver: false,
    scheduleInvalid: false,
    scheduleDraft: false,
    running: true,
    kenRunning: false,
    autopilotReviewing: false,
    cancelling: false,
    sendDisabled: false,
    input: "",
    setInput: noop,
    caret: 0,
    setCaret: noop,
    fillScheduleInterval: noop,
    slashOpen: false,
    slashMatches: [],
    clampedSlashIndex: 0,
    pickSlashCommand: noop,
    setSlashIndex: noop,
    mentionOpen: false,
    fileMatches: [],
    clampedFileIndex: 0,
    mention: null,
    setMention: noop,
    pickMentionFile: noop,
    setFileIndex: noop,
    updateMention: noop,
    attachments: [],
    attachmentsLoading: false,
    removeAttachment: noop,
    addFiles: async () => {},
    fileInputRef: createRef(),
    mentionedPaths: [],
    removeMentionChip: noop,
    sendCount: 0,
    enhanceAnim: null,
    onEnhanceAnimDone: noop,
    enhancement: null,
    setEnhancement: noop,
    enhancing: false,
    enhanceHintVisible: false,
    runEnhance: async () => {},
    kenActive: false,
    shellMode: false,
    shellMenu: null,
    kenInputParts: null,
    attachInput: noop,
    displayPlaceholder: "Ask anything",
    lastKeystrokeAtRef: { current: 0 },
    historyIndex: null,
    setHistoryIndex: noop,
    navigateHistory: () => false,
    submit: noop,
    requestCancel: noop,
    attachable: true,
    ...over,
  };
}

function ask(over: Partial<ComposerAsk> = {}): ComposerAsk {
  return {
    prompt: { id: "p", questions: [choice, closed] },
    page: 0,
    picks: [],
    onPick: vi.fn(),
    onBack: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
}

const field = (): HTMLTextAreaElement => screen.getByRole("combobox") as HTMLTextAreaElement;

afterEach(cleanup);

describe("Composer with an open question", () => {
  it("swaps send/stop and attach for Next, with the question's placeholder", () => {
    render(<Composer {...props({ ask: ask() })} />);
    expect(screen.getByRole("radiogroup", { name: "Which database?" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Attach files" })).toBeNull();
    expect(screen.queryByTitle("Stop the run")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    expect(field().placeholder).toBe("Type your own answer, or pick an option above");
  });

  it("picks with digits only while the field is empty, and Enter goes on once answerable", () => {
    const a = ask();
    const submit = vi.fn();
    const { rerender } = render(<Composer {...props({ ask: a, submit })} />);
    fireEvent.keyDown(field(), { key: "2" });
    expect(a.onPick).toHaveBeenCalledWith("SQLite");
    fireEvent.keyDown(field(), { key: "1", metaKey: true });
    expect(a.onPick).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(submit).not.toHaveBeenCalled();

    rerender(<Composer {...props({ ask: a, submit, input: "2 tables" })} />);
    fireEvent.keyDown(field(), { key: "1" });
    expect(a.onPick).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("closes an untouched first page on Esc, but keeps a started answer", () => {
    const a = ask();
    const { rerender } = render(<Composer {...props({ ask: a })} />);
    expect(screen.getByRole("button", { name: "Close without answering" }).title).toBe(
      "Close without answering · Esc",
    );
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(a.onClose).toHaveBeenCalledTimes(1);
    rerender(<Composer {...props({ ask: { ...a, picks: ["pg"] } })} />);
    expect(field().placeholder).toBe(
      "Type your own answer, or leave this blank to use the selected option",
    );
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(a.onClose).toHaveBeenCalledTimes(1);
  });

  it("goes back on a later page, ends on Submit, and locks the field when free text is off", () => {
    const a = ask({ page: 1 });
    render(<Composer {...props({ ask: a })} />);
    expect(screen.getByRole("button", { name: "Submit" })).toBeTruthy();
    expect(field().readOnly).toBe(true);
    expect(field().placeholder).toBe("Pick an option above");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(a.onBack).toHaveBeenCalledTimes(2);
    expect(a.onClose).not.toHaveBeenCalled();
  });

  // Regression: the panel stayed for an exit fade, holding the box tall, so the
  // chat rose for the answer and dropped once the panel left.
  it("drops the question panel in the same render the answer is sent", () => {
    const { rerender } = render(<Composer {...props({ ask: ask() })} />);
    expect(screen.getByRole("group", { name: "GG Coder needs your answer" })).toBeTruthy();
    rerender(<Composer {...props({ ask: null })} />);
    expect(screen.queryByRole("group", { name: "GG Coder needs your answer" })).toBeNull();
  });
});

it.each(["/", "@"])(
  "dismisses %s on an outside press without clearing the draft on refocus",
  (input) => {
    const setMention = vi.fn();
    const setInput = vi.fn();
    render(
      <Composer
        {...props({
          input,
          setMention,
          setInput,
          slashOpen: input === "/",
          mentionOpen: input === "@",
        })}
      />,
    );
    fireEvent.pointerDown(field());
    expect(setMention).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    fireEvent.blur(field());
    fireEvent.focus(field());
    expect(setMention).toHaveBeenCalledExactlyOnceWith(null);
    expect(setInput).not.toHaveBeenCalled();
    expect(field().value).toBe(input);
  },
);
