import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { openWhatsNewWindow } from "./agent";
import { CHANGELOG } from "./changelog";
import { useSettingsPageReady } from "./settings-ready";
import backgroundCredits from "../public/backgrounds/credits.txt?raw";
import { LinkPill, Pill, SetLink, SetRow, SetSection, SetWide } from "./settings-ui";
import { releaseText } from "./WhatsNewParts";
import {
  buildShipLog,
  dayHeadline,
  dayOfVersion,
  formatLongDate,
  formatShipDate,
  localIsoDate,
  versionsLabel,
  type ShipDay,
  type ShipLevel,
  type ShipLog,
} from "./about-ship-log";
import {
  aboutLines,
  GG_CODER_STARTED,
  SKOOL_URL,
  SOURCE_URL,
  YOUTUBE_URL,
  type KenSay,
} from "./about-content";
import "./AboutPage.css";

/**
 * Settings → About: Ken says hello in a typed line, then where to learn with
 * him, the desktop app's releases by day (read from the changelog), the
 * licence and the credits, all as Settings rows.
 */
export function AboutPage(): React.ReactElement {
  const [version, setVersion] = useState<string | null>(null);
  const [showCredits, setShowCredits] = useState(false);
  const [versionRead, setVersionRead] = useState(false);
  // The installed version marks its day on the log; wait for it so the mark
  // doesn't pop in after the page shows.
  useSettingsPageReady(versionRead);
  useEffect(() => {
    let live = true;
    void getVersion()
      .then((v) => {
        if (live) setVersion(v);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setVersionRead(true);
      });
    return () => {
      live = false;
    };
  }, []);
  const log = useMemo(() => buildShipLog(CHANGELOG, localIsoDate(new Date())), []);
  const lines = useMemo(() => aboutLines(log), [log]);
  return (
    <div className="about">
      <KenQuote lines={lines} start={versionRead} />
      <SetSection title="Ken">
        <SetRow name="Learn with Ken on Skool" desc="Ken helps people learn to build with AI">
          <LinkPill href={SKOOL_URL}>Open Skool</LinkPill>
        </SetRow>
        <SetRow name="YouTube" desc="How things like GG Coder get built">
          <LinkPill href={YOUTUBE_URL}>Watch</LinkPill>
        </SetRow>
      </SetSection>
      <SetSection title="Releases">
        <SetWide>
          <dl className="about-stats">
            <div>
              <dt>Your version</dt>
              <dd>{version ? `v${version}` : "\u2014"}</dd>
            </div>
            <div>
              <dt>Releases</dt>
              <dd>{log.releases}</dd>
            </div>
            <div>
              <dt>CLI since</dt>
              <dd>{formatLongDate(GG_CODER_STARTED)}</dd>
            </div>
            <div>
              <dt>App since</dt>
              <dd>{formatLongDate(log.firstDate)}</dd>
            </div>
          </dl>
        </SetWide>
        <ShipLogRows log={log} version={version} />
        <SetRow name="Release notes" desc="What changed in every version">
          <Pill onClick={() => void openWhatsNewWindow("calm").catch(() => {})}>
            Read every release
          </Pill>
        </SetRow>
      </SetSection>
      <SetSection title="Licence">
        {/* AGPL-3.0 "Appropriate Legal Notices": license, no warranty, where the source is. */}
        <SetRow
          name="GNU AGPL-3.0"
          desc="GG Coder is free software under the GNU AGPL-3.0, with no warranty"
        >
          <LinkPill href={SOURCE_URL}>Source code</LinkPill>
        </SetRow>
        <SetRow name="Credits" desc="Font: Cascadia Code by Microsoft. Home's hero by ascii.rest">
          <Pill aria-expanded={showCredits} onClick={() => setShowCredits((open) => !open)}>
            Background credits
          </Pill>
        </SetRow>
        {showCredits && <BackgroundCredits />}
      </SetSection>
    </div>
  );
}

function BackgroundCredits(): React.ReactElement {
  const entries = backgroundCredits.trim().split(/\r?\n\r?\n/);
  return (
    <SetWide>
      <div className="about-credits" role="region" aria-label="Background credits">
        {entries.map((entry) => {
          const [text, href] = entry.split(/\r?\n/);
          if (!href) return <p key={text}>{text}</p>;
          const separator = text.indexOf(": ");
          const link = (
            <SetLink href={href}>{separator >= 0 ? text.slice(separator + 2) : text}</SetLink>
          );
          return separator >= 0 ? (
            <p key={text}>
              {text.slice(0, separator + 2)}
              {link}
            </p>
          ) : (
            <h4 key={text}>{link}</h4>
          );
        })}
      </div>
    </SetWide>
  );
}

const CHAR_MS = 30;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Ken's lines, typed out one at a time with a caret. A click (or
 * Enter) finishes the line or moves to the next; after the last he starts
 * over. With less motion each line shows whole.
 */
export function KenQuote({
  lines,
  start,
}: {
  lines: readonly KenSay[];
  /** Start typing now (the page has shown). */
  start: boolean;
}): React.ReactElement {
  const [reduced] = useState(prefersReducedMotion);
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(0);
  const line = lines[index] ?? lines[0];
  const length = line?.text.length ?? 0;
  const typing = start && shown < length;
  const last = index === lines.length - 1;

  useEffect(() => {
    if (!typing) return;
    if (reduced) {
      setShown(length);
      return;
    }
    const id = window.setTimeout(() => setShown((n) => n + 1), CHAR_MS);
    return () => window.clearTimeout(id);
  }, [typing, shown, length, reduced]);

  const onClick = useCallback(() => {
    if (!start) return;
    if (typing) {
      setShown(length);
      return;
    }
    setIndex((i) => (i + 1) % lines.length);
    setShown(0);
  }, [start, typing, length, lines.length]);

  const action = typing ? "Show all" : last ? "Start over" : "Next";
  return (
    <>
      <button
        type="button"
        className="cs-quote"
        data-line={line?.text}
        aria-label={
          line ? `Ken, ${index + 1} of ${lines.length}: ${line.text} ${action}` : undefined
        }
        onClick={onClick}
      >
        <span aria-hidden="true">
          <span className="said">{line?.text.slice(0, shown)}</span>
          <span className="caret">{"▌"}</span>
        </span>
      </button>
      {/* Read out once, whole, when a line starts (not letter by letter). */}
      <p className="sr-only" aria-live="polite">
        {line && start ? `Ken: ${line.text}` : ""}
      </p>
    </>
  );
}

function releasesLabel(count: number): string {
  return count === 1 ? "1 release" : `${count} releases`;
}

const LEVELS: readonly ShipLevel[] = [0, 1, 2, 3, 4];

/**
 * The ship log, across the page: a column per week since the first release,
 * a cell per day, brighter for more releases. Pointing at a day (or arrowing to it) reads out
 * what shipped under the grid; it opens on the day your version shipped. One
 * Tab stop: the arrow keys move a day (up, down) or a week (left, right).
 */
export function ShipLogRows({
  log,
  version,
}: {
  log: ShipLog;
  version: string | null;
}): React.ReactElement {
  const gridRef = useRef<HTMLDivElement>(null);
  const yours = useMemo(() => dayOfVersion(log, version), [log, version]);
  const [picked, setPicked] = useState<string | null>(null);
  const selected =
    log.days.find((day) => day.date === picked) ??
    yours ??
    log.lastShipped ??
    log.days[log.days.length - 1] ??
    null;

  function moveTo(day: ShipDay | undefined): void {
    if (!day) return;
    setPicked(day.date);
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${day.date}"]`)?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, day: ShipDay): void {
    const at = log.days.indexOf(day);
    const step: Record<string, number> = {
      ArrowUp: -1,
      ArrowDown: 1,
      ArrowLeft: -7,
      ArrowRight: 7,
    };
    let next: ShipDay | undefined;
    const delta = step[event.key];
    if (delta !== undefined) next = log.days[at + delta];
    else if (event.key === "Home") next = log.days[0];
    else if (event.key === "End") next = log.days[log.days.length - 1];
    else return;
    event.preventDefault();
    moveTo(next);
  }

  const calStyle: CSSProperties & Record<"--weeks", number> = { "--weeks": log.weeks };
  return (
    <SetWide>
      <div className="about-log">
        <div
          ref={gridRef}
          className="about-cal"
          role="group"
          aria-label="Releases by day. Brighter means more releases"
          style={calStyle}
        >
          {log.months.map((month) => (
            <span
              key={`${month.label}-${month.week}`}
              className="about-cal-month"
              style={{ gridColumn: month.week + 2 }}
              aria-hidden="true"
            >
              {month.label}
            </span>
          ))}
          {["Mon", "Wed", "Fri"].map((name, i) => (
            <span
              key={name}
              className="about-cal-weekday"
              style={{ gridRow: i * 2 + 2 }}
              aria-hidden="true"
            >
              {name}
            </span>
          ))}
          {log.days.map((day) => {
            const isSelected = day === selected;
            const isYours = day === yours;
            return (
              <button
                key={day.date}
                type="button"
                className="about-day"
                data-date={day.date}
                data-level={day.level}
                data-yours={isYours ? "" : undefined}
                aria-current={isSelected ? "true" : undefined}
                aria-label={`${formatShipDate(day.date)}: ${
                  day.releases.length === 0 ? "no releases" : releasesLabel(day.releases.length)
                }${isYours ? ", your version" : ""}`}
                tabIndex={isSelected ? 0 : -1}
                style={{ gridColumn: day.week + 2, gridRow: day.weekday + 2 }}
                onMouseEnter={() => setPicked(day.date)}
                onFocus={() => setPicked(day.date)}
                onClick={() => setPicked(day.date)}
                onKeyDown={(event) => onKeyDown(event, day)}
              />
            );
          })}
        </div>
        <div className="about-log-foot">
          {selected && <ShipReadout day={selected} isYours={selected === yours} />}
          <div className="about-cal-key" aria-hidden="true">
            <span>Less</span>
            {LEVELS.map((level) => (
              <i key={level} className="about-day" data-level={level} />
            ))}
            <span>More</span>
          </div>
        </div>
      </div>
    </SetWide>
  );
}

/** What shipped on the day in focus: the date, the versions, the lead feature. */
function ShipReadout({ day, isYours }: { day: ShipDay; isYours: boolean }): React.ReactElement {
  const lead = dayHeadline(day);
  const meta = [
    formatShipDate(day.date),
    day.releases.length === 0 ? "No releases" : releasesLabel(day.releases.length),
    day.releases.length > 0 ? versionsLabel(day) : null,
    isYours ? "Your version" : null,
  ].filter(Boolean);
  return (
    // Re-keyed per day, so each one fades in where the last one was.
    <div className="about-readout fade-swap" key={day.date}>
      <p className="about-readout-meta">{meta.join(" · ")}</p>
      <p className="about-readout-line">
        {lead ? releaseText(lead.headline) : "No release."}
        {lead && lead.more > 0 && (
          <span className="about-readout-more">{` +${lead.more} more that day`}</span>
        )}
      </p>
    </div>
  );
}
