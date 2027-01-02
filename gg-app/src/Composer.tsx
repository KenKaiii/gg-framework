import type { PreviewNotes } from "./preview-notes";
import { MARK_LIMIT, NOTE_LIMIT, chipName } from "../live-preview/protocol";
import type { StopSource } from "./run-stopped";
import { Icon } from "./Icon";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { ShellCommandMenu } from "./ShellCommandMenu";
import type { ConversationTurn, ShellSuggestion } from "./agent";
import { openImage } from "./ImageViewer";
import {
  conversationReferences,
  cancelKen,
  prewarmCache,
  type FileHit,
  type SkillInfo,
  type WorkspaceMode,
} from "./agent";
import { commandSpans, type MenuToken } from "./composer-tokens";
import { menuOptionId } from "./menu-rows";
import { SkillChips } from "./SkillChips";
import { SkillMenu } from "./SkillMenu";
import { useMenuAnchorX } from "./textarea-caret";
import { AttachmentBar, PickedElementBar, type PickedChip } from "./AttachmentBar";
import type { PendingAttachment } from "./attachments";
import { EnhanceDissolve } from "./EnhanceDissolve";
import { Modal } from "./Modal";
import type { ConversationPreview } from "./agent";
import { FileMentionMenu } from "./FileMentionMenu";
import { FloatingSurface } from "./FloatingSurface";
import { type DraftEnhancement, followDraftEdit } from "./PromptEnhancement";
import { ReferencedFiles } from "./ReferencedFiles";
import { ScheduleHint } from "./ScheduleHint";
import { ShimmerText } from "./ShimmerText";
import { SlashMenu, type MenuCommand } from "./SlashMenu";
import { theme } from "./theme";
import { WorkingBeam } from "./WorkingBeam";
import { sendKeyAction } from "./send-key";
import { SendGlyph } from "./SendGlyph";
import { DecodeText } from "./AsciiDecode";
import { AskPanel } from "./AskPanel";
import { askAllowsText, askPlaceholder, askValueOf, canAnswer, escAction } from "./ask-flow";
import type { AskUserPrompt } from "./ask-user";

/** An open `ask_user` question, answered from the message box. App owns its state. */
export interface ComposerAsk {
  prompt: AskUserPrompt;
  /** 0-based: the question on screen. */
  page: number;
  /** The picks on this page. */
  picks: readonly string[];
  deferred?: boolean;
  kenLeft?: string;
  onPick: (value: string) => void;
  onBack: () => void;
  onClose: () => void;
}

export interface ComposerProps {
  workspaceMode: WorkspaceMode;
  composerRef: RefObject<HTMLDivElement | null>;
  isFileDragOver: boolean;
  scheduleInvalid: boolean;
  scheduleDraft: boolean;
  running: boolean;
  kenRunning: boolean;
  autopilotReviewing: boolean;
  cancelling: boolean;
  sendDisabled: boolean;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  caret: number;
  setCaret: Dispatch<SetStateAction<number>>;
  fillScheduleInterval: (preset: string) => void;
  slashOpen: boolean;
  /** What was typed after `/`. */
  slashQuery?: string;
  slashMatches: MenuCommand[];
  clampedSlashIndex: number;
  pickSlashCommand: (cmd: MenuCommand) => void;
  setSlashIndex: Dispatch<SetStateAction<number>>;
  mentionOpen: boolean;
  conversation?: {
    open: boolean;
    browse?: () => void;
    close: () => void;
    select: (turn: ConversationTurn) => void;
    picked: (PickedChip & { turn: string })[];
    remove: (turn: string) => void;
  };
  fileMatches: FileHit[];
  /** The file search for the typed `@` word hasn't answered yet. */
  fileSearching?: boolean;
  clampedFileIndex: number;
  mention: MenuToken | null;
  setMention: Dispatch<SetStateAction<MenuToken | null>>;
  pickMentionFile: (file: FileHit) => void;
  setFileIndex: Dispatch<SetStateAction<number>>;
  updateMention: (text: string, caret: number) => void;
  attachments: PendingAttachment[];
  attachmentOwner?: string | null;
  restoringDraft?: boolean;
  attachmentsLoading: boolean;
  removeAttachment: (id: number) => void;
  addFiles: (files: FileList | File[]) => Promise<void>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  mentionedPaths: string[];
  removeMentionChip: (p: string) => void;
  /** The `$` skills picker. */
  skillMenu?: SkillMenuState;
  pickedSkills?: readonly string[];
  removeSkillChip?: (name: string) => void;
  /** Known `/command` names (lowercase), coloured where they're typed. */
  commandNames?: ReadonlySet<string>;
  /** Bumped by every send; the strips a send clears leave in that same commit. */
  sendCount: number;
  /** An element picked in the preview panel, sent with the next message. */
  previewNotes?: PreviewNotes;
  onVisitMark?: () => void;
  picked?: PickedChip | null;
  onRemovePicked?: () => void;
  enhanceAnim: { oldText: string; newText: string | null } | null;
  onEnhanceAnimDone: () => void;
  enhancement: DraftEnhancement | null;
  setEnhancement: Dispatch<SetStateAction<DraftEnhancement | null>>;
  enhancing: boolean;
  enhanceHintVisible: boolean;
  runEnhance: () => Promise<void>;
  kenActive: boolean;
  /** The input starts with `!`: it runs a command instead of messaging GG. */
  shellMode: boolean;
  /** The `!` picker, when it has commands to offer. */
  shellMenu: ShellMenu | null;
  kenInputParts: { lead: string; token: string; rest: string } | null;
  attachInput: (el: HTMLTextAreaElement | null) => void;
  displayPlaceholder: string;
  // During a switch the prompt can stay visible without accepting Enter.
  doubleCheck?: string | null;
  lastKeystrokeAtRef: MutableRefObject<number>;
  historyIndex: number | null;
  setHistoryIndex: Dispatch<SetStateAction<number | null>>;
  navigateHistory: (dir: -1 | 1, el: HTMLTextAreaElement) => boolean;
  submit: () => void;
  requestCancel: (source: StopSource) => void;
  // An extra button after the attach button (the live preview's element picker).
  leadAction?: ReactNode;
  /** Show the leading + that attaches files. */
  attachable?: boolean;
  /** A question waiting on the user: the box answers it instead of sending a message. */
  ask?: ComposerAsk | null;
}

/** The `$` skills picker's state; App owns it, the composer drives it. */
export interface SkillMenuState {
  open: boolean;
  query: string;
  matches: readonly SkillInfo[];
  activeIndex: number;
  setActiveIndex: (index: number) => void;
  pick: (skill: SkillInfo) => void;
}

const NO_NAMES: ReadonlySet<string> = new Set();
const NO_SKILLS: readonly string[] = [];

/** The `!` command picker's state; App owns it, the composer drives it. */
export interface ShellMenu {
  matches: readonly ShellSuggestion[];
  activeIndex: number;
  setActiveIndex: (index: number) => void;
  /** ↑/↓: move the highlight. */
  navigate: (delta: 1 | -1) => void;
  /** Enter fills the highlighted command (bare `!`, or after ↑/↓) instead of running the typed one. */
  enterPicks: boolean;
  /** Put the command in the input (Enter/Tab/click). */
  pick: (s: ShellSuggestion) => void;
  /** Esc: close until the input changes. */
  dismiss: () => void;
  trusted: boolean;
  revokeTrust: () => void;
}

/**
 * The chat composer box: menus, attachment/reference bars, the textarea with
 * its keyboard handling, send/stop and the Enhance pill. State lives in App;
 * this is a pure render of it. Extracted from App.tsx.
 */
export function Composer({
  workspaceMode,
  composerRef,
  isFileDragOver,
  scheduleInvalid,
  scheduleDraft,
  running,
  kenRunning,
  autopilotReviewing,
  cancelling,
  sendDisabled,
  input,
  setInput,
  caret,
  setCaret,
  fillScheduleInterval,
  slashOpen,
  slashQuery = "",
  slashMatches,
  clampedSlashIndex,
  pickSlashCommand,
  setSlashIndex,
  mentionOpen,
  conversation,
  fileMatches,
  fileSearching = false,
  clampedFileIndex,
  mention,
  setMention,
  pickMentionFile,
  setFileIndex,
  updateMention,
  attachments,
  attachmentOwner,
  restoringDraft,
  attachmentsLoading,
  removeAttachment,
  addFiles,
  fileInputRef,
  mentionedPaths,
  removeMentionChip,
  skillMenu,
  pickedSkills = NO_SKILLS,
  removeSkillChip,
  commandNames = NO_NAMES,
  sendCount,
  previewNotes,
  onVisitMark,
  picked = null,
  onRemovePicked,
  enhanceAnim,
  onEnhanceAnimDone,
  enhancement,
  setEnhancement,
  enhancing,
  enhanceHintVisible,
  runEnhance,
  kenActive,
  shellMode,
  shellMenu,
  kenInputParts,
  attachInput,
  displayPlaceholder,
  doubleCheck = null,
  lastKeystrokeAtRef,
  historyIndex,
  setHistoryIndex,
  navigateHistory,
  submit,
  requestCancel,
  leadAction,
  attachable = false,
  ask = null,
}: ComposerProps): React.ReactElement {
  const keyAction = sendKeyAction({ shellMode, running, kenRunning, autopilotReviewing });
  const askQuestion = ask ? (ask.prompt.questions[ask.page] ?? null) : null;
  const askReady = askQuestion !== null && ask !== null && canAnswer(askQuestion, ask.picks, input);
  const askLast = ask !== null && ask.page >= ask.prompt.questions.length - 1;
  const askEsc = ask ? escAction(ask.page, askReady || input.trim() !== "") : "none";
  // A question that takes no free text leaves the field read-only on that page.
  const askLocked = askQuestion !== null && !askAllowsText(askQuestion);
  const stopping = keyAction !== "send";
  const [enhanceStir, setEnhanceStir] = useState(0);
  // Keep the restored label settled when the session becomes interactive.
  const [restoredHint, setRestoredHint] = useState(false);
  if (enhanceHintVisible && restoringDraft && !restoredHint) setRestoredHint(true);
  if (!enhanceHintVisible && restoredHint) setRestoredHint(false);
  const listBase = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  // Menus hide while the message box or the window is out of focus; the typed
  // word stays, so they come back on focus.
  const [inputBlurred, setInputBlurred] = useState(false);
  const [windowBlurred, setWindowBlurred] = useState(false);
  useEffect(() => {
    const onFocus = (): void => setWindowBlurred(false);
    const onBlur = (): void => setWindowBlurred(true);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
  const menusShown = !inputBlurred && !windowBlurred;
  const slashShown = menusShown && !scheduleDraft && slashOpen;
  const fileShown = menusShown && mentionOpen;
  const fileCount = fileMatches.length + (conversation?.browse ? 1 : 0);
  const skillShown = menusShown && Boolean(skillMenu?.open);
  const shellShown = menusShown && shellMenu !== null;
  const tokenMenu = slashShown || fileShown || skillShown;
  useEffect(() => {
    if (!tokenMenu) return;
    // A transcript mouse-up refocuses the field; blur alone would reopen the menu.
    const dismiss = (event: PointerEvent): void => {
      if (event.target instanceof Node && !composerRef.current?.contains(event.target))
        setMention(null);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [tokenMenu, composerRef, setMention]);
  // The one menu the message box drives, for its combobox attributes.
  const activeList = shellShown
    ? { id: `${listBase}-shell`, index: shellMenu.activeIndex, count: shellMenu.matches.length }
    : fileShown
      ? { id: `${listBase}-files`, index: clampedFileIndex, count: fileCount }
      : skillShown && skillMenu
        ? {
            id: `${listBase}-skills`,
            index: skillMenu.activeIndex,
            count: skillMenu.matches.length,
          }
        : slashShown
          ? { id: `${listBase}-commands`, index: clampedSlashIndex, count: slashMatches.length }
          : null;
  // Each menu sits above the box at the word that opened it (`!` at the start).
  const menuAnchor = shellShown
    ? 0
    : (slashShown || fileShown || skillShown) && mention
      ? mention.from
      : null;
  useMenuAnchorX(composerRef, menuAnchor, input);
  // Known `/command` words are coloured in the box, through an overlay like `@Ken`'s.
  const tokenSpans =
    kenActive || shellMode || enhanceAnim || commandNames.size === 0
      ? []
      : commandSpans(input, commandNames);
  const tokenOverlayRef = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={composerRef}
      className={`inputwrap${isFileDragOver ? " dragover" : ""}${
        scheduleInvalid ? " schedule-invalid" : ""
      }${shellMode ? " shell-mode" : ""}`}
    >
      <WorkingBeam active={running || kenRunning || autopilotReviewing} />
      {scheduleDraft && (
        <ScheduleHint input={input} caret={caret} onPickInterval={fillScheduleInterval} />
      )}
      <FloatingSurface>
        {slashShown && (
          <SlashMenu
            commands={slashMatches}
            query={slashQuery}
            activeIndex={clampedSlashIndex}
            listId={`${listBase}-commands`}
            onSelect={pickSlashCommand}
            onHover={setSlashIndex}
          />
        )}
      </FloatingSurface>
      <FloatingSurface>
        {shellShown && (
          <ShellCommandMenu
            suggestions={shellMenu.matches}
            activeIndex={shellMenu.activeIndex}
            listId={`${listBase}-shell`}
            trusted={shellMenu.trusted}
            onRevokeTrust={shellMenu.revokeTrust}
            onSelect={shellMenu.pick}
            onHover={shellMenu.setActiveIndex}
          />
        )}
      </FloatingSurface>
      {conversation?.open && (
        <ConversationPicker
          load={conversationReferences}
          onClose={conversation.close}
          onSelect={conversation.select}
        />
      )}
      <FloatingSurface>
        {fileShown && (
          <FileMentionMenu
            files={fileMatches}
            onConversation={conversation?.browse}
            query={mention?.query ?? ""}
            loading={fileSearching}
            activeIndex={clampedFileIndex}
            isRecent={mention?.query === ""}
            listId={`${listBase}-files`}
            onSelect={pickMentionFile}
            onHover={setFileIndex}
          />
        )}
      </FloatingSurface>
      <FloatingSurface>
        {skillShown && skillMenu ? (
          <SkillMenu
            skills={skillMenu.matches}
            query={skillMenu.query}
            activeIndex={skillMenu.activeIndex}
            listId={`${listBase}-skills`}
            onSelect={skillMenu.pick}
            onHover={skillMenu.setActiveIndex}
          />
        ) : null}
      </FloatingSurface>
      {/* Gone in the same commit as the answer: a panel kept for an exit fade
          held the box tall, so the chat rose for the answer and then dropped. */}
      {ask && (
        <AskPanel
          prompt={ask.prompt}
          page={ask.page}
          picks={ask.picks}
          deferred={ask.deferred}
          kenLeft={ask.kenLeft}
          onPick={ask.onPick}
          onClose={ask.onClose}
          closesOnEsc={askEsc === "close"}
        />
      )}
      {/* An answer carries no attachments, files, skills or picked element. */}
      {!ask && (
        <>
          {previewNotes && <PreviewNotesBar notes={previewNotes} onVisit={onVisitMark} />}
          <PickedElementBar
            picked={picked}
            onRemove={() => onRemovePicked?.()}
            sendCount={sendCount}
          />
          <AttachmentBar
            key={attachmentOwner}
            restoring={restoringDraft}
            attachments={attachments}
            onRemove={removeAttachment}
            onOpenImage={(src, from) => openImage(src, from)}
            sendCount={sendCount}
          />
          {conversation?.picked.map((chip) => (
            <PickedElementBar
              key={chip.turn}
              picked={chip}
              onRemove={() => conversation.remove(chip.turn)}
              sendCount={sendCount}
              icon="chat-dots"
            />
          ))}
          <ReferencedFiles
            paths={mentionedPaths}
            onRemove={removeMentionChip}
            sendCount={sendCount}
          />
          <SkillChips
            names={pickedSkills}
            onRemove={(name) => removeSkillChip?.(name)}
            sendCount={sendCount}
          />
        </>
      )}
      <div className="inputrow">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        {attachable && !ask && (
          <button
            type="button"
            className="icon-circle attach-key"
            title="Attach files"
            aria-label="Attach files"
            onClick={() => fileInputRef.current?.click()}
          >
            <Icon name="add" size={16} />
          </button>
        )}
        {!ask && leadAction}
        <div className="input-stack">
          {enhanceAnim && (
            <EnhanceDissolve
              oldText={enhanceAnim.oldText}
              newText={enhanceAnim.newText}
              onDone={onEnhanceAnimDone}
            />
          )}
          {/* `@Ken` active: a textarea can't color just one token, so we mirror
            the input in an aligned overlay where the leading `@Ken` shimmers
            in Ken's color. The textarea text below is made transparent (caret
            stays visible) so only this styled copy shows. Metrics match
            `.input` 1:1 so wrapping/caret line up. */}
          {kenActive && kenInputParts && (
            <div className="ken-input-highlight" aria-hidden="true">
              {kenInputParts.lead}
              <ShimmerText base={theme.ken}>{kenInputParts.token}</ShimmerText>
              {kenInputParts.rest}
            </div>
          )}
          {tokenSpans.length > 0 && (
            <div ref={tokenOverlayRef} className="input-tokens" aria-hidden="true">
              {tokenSpans.map((span, i) => (
                <TokenRun
                  key={span.from}
                  text={input.slice(i === 0 ? 0 : (tokenSpans[i - 1]?.to ?? 0), span.from)}
                  token={input.slice(span.from, span.to)}
                />
              ))}
              {input.slice(tokenSpans[tokenSpans.length - 1]?.to ?? 0)}
              {/* A trailing newline needs a glyph after it to take up its line. */}
              {input.endsWith("\n") ? "\u200b" : null}
            </div>
          )}
          <textarea
            ref={attachInput}
            data-composer-input=""
            data-double-check={(!askQuestion && doubleCheck !== null) || undefined}
            className={`input${enhanceAnim ? " input-anim" : ""}${kenActive ? " input-ken" : ""}${
              shellMode ? " input-shell" : ""
            }${tokenSpans.length > 0 ? " input-tokened" : ""}`}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={activeList !== null}
            aria-controls={activeList?.id}
            aria-activedescendant={
              activeList && activeList.count > 0
                ? menuOptionId(activeList.id, activeList.index)
                : undefined
            }
            onFocus={() => setInputBlurred(false)}
            onBlur={() => setInputBlurred(true)}
            onScroll={(e) => {
              if (tokenOverlayRef.current)
                tokenOverlayRef.current.scrollTop = e.currentTarget.scrollTop;
            }}
            rows={1}
            // Lock the input while the dissolve→decode animation plays: the caret
            // is invisible, so typing would be silently discarded and Enter would
            // submit the un-enhanced draft mid-animation.
            readOnly={enhanceAnim !== null || askLocked}
            value={input}
            placeholder={
              askQuestion
                ? askPlaceholder(askQuestion, ask !== null && ask.picks.length > 0)
                : workspaceMode === "chat"
                  ? "Ask anything\u2026"
                  : workspaceMode === "motion"
                    ? "Describe a video, paste a link, or drop a PDF\u2026"
                    : (doubleCheck ?? displayPlaceholder)
            }
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files);
              if (files.length > 0 && !ask) {
                e.preventDefault();
                void addFiles(files);
              }
            }}
            onChange={(e) => {
              const now = Date.now();
              if (!running && now - lastKeystrokeAtRef.current > 4 * 60_000) {
                void prewarmCache();
              }
              lastKeystrokeAtRef.current = now;
              setInput(e.target.value);
              setSlashIndex(0);
              setCaret(e.target.selectionStart ?? e.target.value.length);
              // Typing exits history-recall mode so ↑/↓ start fresh next time.
              if (historyIndex !== null) setHistoryIndex(null);
              // Re-anchor the corrected terms onto the edited text so their
              // highlights survive edits; terms the edit touched are dropped.
              if (enhancement && e.target.value !== enhancement.plain)
                setEnhancement(followDraftEdit(enhancement, input, e.target.value));
              updateMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
            }}
            onClick={(e) => {
              const el = e.currentTarget;
              setCaret(el.selectionStart ?? el.value.length);
              updateMention(el.value, el.selectionStart ?? el.value.length);
            }}
            onKeyUp={(e) => {
              const el = e.currentTarget;
              setCaret(el.selectionStart ?? el.value.length);
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                updateMention(el.value, el.selectionStart ?? el.value.length);
              }
            }}
            onKeyDown={(e) => {
              // While the dissolve→decode animation plays the input is locked;
              // swallow keys so Enter can't submit the un-enhanced draft.
              if (enhanceAnim) {
                e.preventDefault();
                return;
              }
              const arrow = e.key === "ArrowDown" || e.key === "ArrowUp";
              const delta = e.key === "ArrowDown" ? 1 : -1;
              // Tab or Enter picks the lit row, when the menu has one.
              const picks = e.key === "Tab" || (e.key === "Enter" && !e.shiftKey);
              const fileRows = fileShown ? fileCount : 0;
              const skillRows = skillShown && skillMenu ? skillMenu.matches.length : 0;
              const slashRows = slashShown ? slashMatches.length : 0;
              if (shellShown && arrow) {
                e.preventDefault();
                shellMenu.navigate(delta);
              } else if (
                shellShown &&
                (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && shellMenu.enterPicks))
              ) {
                e.preventDefault();
                const picked = shellMenu.matches[shellMenu.activeIndex];
                if (picked) shellMenu.pick(picked);
              } else if (shellShown && e.key === "Escape") {
                e.preventDefault();
                shellMenu.dismiss();
              } else if (fileRows > 0 && arrow) {
                e.preventDefault();
                setFileIndex((i) => (i + delta + fileRows) % fileRows);
              } else if (fileRows > 0 && picks) {
                e.preventDefault();
                const file = fileMatches[clampedFileIndex];
                if (file) pickMentionFile(file);
                else conversation?.browse?.();
              } else if (skillRows > 0 && skillMenu && arrow) {
                e.preventDefault();
                skillMenu.setActiveIndex((skillMenu.activeIndex + delta + skillRows) % skillRows);
              } else if (skillRows > 0 && skillMenu && picks) {
                e.preventDefault();
                const skill = skillMenu.matches[skillMenu.activeIndex];
                if (skill) skillMenu.pick(skill);
              } else if (slashRows > 0 && arrow) {
                e.preventDefault();
                setSlashIndex((i) => (i + delta + slashRows) % slashRows);
              } else if (slashRows > 0 && picks) {
                e.preventDefault();
                const cmd = slashMatches[clampedSlashIndex];
                if (cmd) pickSlashCommand(cmd);
              } else if ((fileShown || skillShown || slashShown) && e.key === "Escape") {
                // Esc closes the menu; the draft stays as typed.
                e.preventDefault();
                setMention(null);
              } else if (ask && askQuestion) {
                // A question owns the rest of the keys: digits pick while the
                // field is empty, Enter goes on, Esc goes back or closes.
                const options = askQuestion.options ?? [];
                const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
                if (plain && /^[1-9]$/.test(e.key) && input === "") {
                  const option = options[Number(e.key) - 1];
                  if (option) {
                    e.preventDefault();
                    ask.onPick(askValueOf(option));
                  }
                } else if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (askReady) submit();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  if (askEsc === "back") ask.onBack();
                  else if (askEsc === "close") ask.onClose();
                }
              } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                // Menus are closed here (handled above), so arrows recall sent
                // prompts shell-style — unless the caret is mid-text in a
                // multi-line draft, where navigateHistory declines and the
                // cursor moves normally.
                if (navigateHistory(e.key === "ArrowUp" ? -1 : 1, e.currentTarget)) {
                  e.preventDefault();
                }
              } else if (e.key === "Enter" && !e.shiftKey) {
                // Enter sends; Shift+Enter inserts a newline (textarea default).
                e.preventDefault();
                submit();
              } else if (e.key === "Escape" && !restoringDraft) {
                // Escape stops whatever the send key would stop.
                if (keyAction === "stop-run" && !cancelling) requestCancel("esc");
                else if (keyAction === "stop-ken") void cancelKen();
              }
            }}
            autoFocus
          />
        </div>
        {/* Send doubles as the stop control mid-run, so the primary action
          never moves. It stays on the text's line while the draft fits one
          line, and drops below with the field once the text wraps. */}
        <div className="inputactions-trailing">
          {/* Enhance sits beside send, in the row, once there's a draft to
            improve: no floating pill over the box's edge. */}
          {!enhanceAnim && !ask && (
            <button
              type="button"
              className={`key key-sm enhance-key${enhancing ? " enhancing" : ""}`}
              data-visible={enhanceHintVisible || undefined}
              title="Rewrite your prompt with clearer wording and the right terms"
              aria-label={enhancing ? "Enhancing\u2026" : "Enhance"}
              data-restored={restoredHint || undefined}
              onPointerEnter={() => {
                setRestoredHint(false);
                setEnhanceStir((n) => n + 1);
              }}
              inert={restoringDraft}
              disabled={enhancing || !enhanceHintVisible}
              aria-hidden={!enhanceHintVisible}
              tabIndex={enhanceHintVisible ? undefined : -1}
              onClick={() => void runEnhance()}
            >
              {/* It decodes in each time it shows, and stirs under the pointer:
                  a rewrite, in the enhancer's own glyphs. The hidden copy holds
                  the key's width, so the glyphs never move it out from under
                  the pointer. */}
              <span className="enhance-label" key={String(enhanceHintVisible)}>
                <span className="enhance-sizer" aria-hidden="true">
                  {enhancing ? "Enhancing\u2026" : "Enhance"}
                </span>
                {restoredHint ? (
                  <span className="enhance-text" aria-hidden="true">
                    Enhance
                  </span>
                ) : (
                  <DecodeText
                    className="enhance-text"
                    stir={enhanceStir}
                    text={enhancing ? "Enhancing\u2026" : "Enhance"}
                  />
                )}
              </span>
            </button>
          )}
          {ask && ask.page > 0 && (
            <button type="button" className="btn btn-sm btn-ghost ask-back" onClick={ask.onBack}>
              Back
            </button>
          )}
          {ask && (
            <button
              type="button"
              className="btn btn-sm btn-primary ask-next"
              disabled={!askReady}
              onClick={submit}
            >
              {askLast ? "Submit" : "Next"}
            </button>
          )}
          {/* A command runs alongside the agent, so mid-run this is Run, not Stop. */}
          {!ask && (
            <button
              className={`icon-circle icon-circle-primary send-key${stopping ? " icon-circle-stop" : ""}`}
              inert={restoringDraft}
              data-armed={(!stopping && !sendDisabled) || undefined}
              title={
                shellMode
                  ? "Run command"
                  : keyAction === "stop-run"
                    ? "Stop the run"
                    : keyAction === "stop-ken"
                      ? "Stop Ken"
                      : attachmentsLoading
                        ? "Loading attachments…"
                        : "Send"
              }
              aria-label={shellMode ? "Run command" : undefined}
              disabled={
                stopping ? cancelling : restoringDraft || sendDisabled || (!shellMode && cancelling)
              }
              onClick={() => {
                if (restoringDraft) return;
                if (keyAction === "stop-run") requestCancel("button");
                else if (keyAction === "stop-ken") void cancelKen();
                else submit();
              }}
            >
              <SendGlyph sendCount={sendCount} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Plain text, then one coloured `/command` word: its `/` dim, its name in the accent. */
function TokenRun({ text, token }: { text: string; token: string }): React.ReactElement {
  return (
    <>
      {text}
      <span className="input-token-trigger">{token.slice(0, 1)}</span>
      <span className="input-token-name">{token.slice(1)}</span>
    </>
  );
}

function PreviewNotesBar({ notes, onVisit }: { notes: PreviewNotes; onVisit?: () => void }) {
  if (!notes.draft.length)
    return notes.recall ? (
      <div className="preview-notes">
        <button
          className="key key-sm"
          type="button"
          onClick={() => {
            notes.recall?.();
            onVisit?.();
          }}
        >
          Revisit last marks
        </button>
      </div>
    ) : null;
  return (
    <div className="preview-notes" role="group" aria-label="Preview notes">
      <div className="preview-notes-head">
        <span>
          {notes.draft.length === MARK_LIMIT ? "Mark limit reached" : "Send preview notes together"}
        </span>
        <button type="button" onClick={notes.clear}>
          Clear
        </button>
      </div>
      {notes.draft.map((m) => {
        const name = m.box.width ? "Region" : chipName(m.element);
        const hint = `${new URL(m.url).pathname}: ${m.element.selector}`;
        return (
          <div className="preview-note" key={m.id} data-active={notes.active === m.id || undefined}>
            <button
              type="button"
              aria-label={`Show mark ${m.id}: ${name}`}
              title={hint}
              onClick={() => {
                notes.show(m.id);
                onVisit?.();
              }}
            >
              #{m.id}
            </button>
            <input
              aria-label={`Note for mark ${m.id}`}
              maxLength={NOTE_LIMIT}
              placeholder={`Add note for ${name}`}
              value={m.note}
              onFocus={() => notes.focus(m.id)}
              onChange={(e) => notes.edit(m.id, e.target.value)}
            />
            <button
              type="button"
              aria-label={`Remove mark ${m.id}`}
              onClick={() => notes.remove(m.id)}
            >
              <Icon name="close" size={12} />
            </button>
            {m.moved !== false && (
              <span role="status">
                {m.moved
                  ? "Target moved or missing. Remove it and mark again."
                  : "Checking target…"}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ConversationPicker({
  load,
  onClose,
  onSelect,
}: {
  load: typeof conversationReferences;
  onClose: () => void;
  onSelect: (turn: ConversationTurn) => void;
}): React.ReactElement {
  const [request, setRequest] = useState<{ source?: string; turn?: string }>({});
  const [page, setPage] = useState<ConversationPreview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void load(request.source, request.turn).then(
      (result) => {
        if (active) setPage(result);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [request, load]);
  function show(source?: string, turn?: string) {
    setFailed(false);
    setPage(null);
    setRequest({ source, turn });
  }
  return (
    <Modal title="Reference a conversation" onClose={onClose}>
      {request.source && (
        <button className="key" type="button" onClick={() => show()}>
          All conversations
        </button>
      )}
      {failed ? (
        <p role="alert">
          Couldn't load a turn.{" "}
          <button className="key" type="button" onClick={() => show(request.source)}>
            Retry
          </button>
        </p>
      ) : !page ? (
        <p role="status">Loading…</p>
      ) : "conversations" in page ? (
        <div className="conversation-options">
          {!page.conversations.length && <p>No other saved conversations in this project.</p>}
          {page.conversations.map(({ source, title }) => (
            <button
              type="button"
              key={source}
              className="slash-item mention-item"
              onClick={() => show(source)}
            >
              <Icon name="chat-dots" size={16} />
              <span className="mention-name">{title}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div aria-live="polite" className="conversation-options" tabIndex={0}>
            <strong>{page.selection.role === "user" ? "You" : "GG Coder"}</strong>
            <p>{page.selection.text}</p>
          </div>
          <div className="conversation-actions">
            <button
              className="key"
              type="button"
              disabled={!page.previous}
              onClick={() => show(request.source, page.previous ?? undefined)}
            >
              Earlier
            </button>
            <button
              className="key"
              type="button"
              disabled={!page.next}
              onClick={() => show(request.source, page.next ?? undefined)}
            >
              Later
            </button>
            <button className="key primary" type="button" onClick={() => onSelect(page.selection)}>
              Attach turn
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
