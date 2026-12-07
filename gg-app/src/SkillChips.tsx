import { useLayoutEffect, useRef } from "react";
import { SolarIcon } from "./SolarIcon";
import { pinSize, usePresenceList } from "./usePresenceList";

/** Exit duration of `.mention-bar.leaving` / `.mention-chip.leaving` (see ReferencedFiles). */
const EXIT_MS = 220;

const keyOf = (name: string): string => name;

/**
 * Chips for each skill picked with `$`, beside the `@` file chips. The names
 * live in state, not in the typed text; they are named to the agent on send.
 */
export function SkillChips({
  names,
  onRemove,
  sendCount = 0,
}: {
  names: readonly string[];
  onRemove: (name: string) => void;
  /** Composer sends so far. A change drops chips the send cleared without an exit (see usePresenceList). */
  sendCount?: number;
}): React.ReactElement | null {
  const shown = usePresenceList(names, keyOf, EXIT_MS, sendCount);
  const empty = shown.length === 0;
  const barLeaving = !empty && shown.every((s) => s.leaving);
  const barRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => pinSize(barRef.current), [barLeaving, empty]);

  if (empty) return null;
  return (
    <div ref={barRef} className={`mention-bar skill-bar${barLeaving ? " leaving" : ""}`}>
      {shown.map(({ item: name, key, leaving }) => (
        <div
          key={key}
          ref={leaving ? pinSize : undefined}
          className={`mention-chip skill-chip${leaving ? " leaving" : ""}`}
          inert={leaving}
          title={`Skill: ${name}`}
        >
          <SolarIcon name="skill" className="mention-chip-icon" />
          <span className="mention-chip-name">{name}</span>
          <button
            className="mention-chip-remove"
            aria-label={`Remove skill ${name}`}
            onClick={() => onRemove(name)}
          >
            <SolarIcon name="close" />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Heading of the appended skills block; shared by writer and parser. */
const SKILL_HEADING = "Skills to use (load each with your skill tool before you start):";

/** Name the picked skills at the end of a prompt, after any referenced files. */
export function appendSkills(text: string, names: readonly string[]): string {
  if (names.length === 0) return text;
  const block = `${SKILL_HEADING}\n${names.map((n) => `- ${n}`).join("\n")}`;
  return text ? `${text}\n\n${block}` : block;
}

/** Inverse of appendSkills, for a restored session's bubbles. Run it before parseReferencedFiles. */
export function parseSkills(full: string): { text: string; skills: string[] } {
  const headOnly = full.startsWith(`${SKILL_HEADING}\n`);
  const idx = headOnly ? 0 : full.lastIndexOf(`\n\n${SKILL_HEADING}\n`);
  if (idx < 0) return { text: full, skills: [] };
  const text = headOnly ? "" : full.slice(0, idx);
  const lines = full
    .slice(headOnly ? 0 : idx + 2)
    .split("\n")
    .slice(1);
  const skills: string[] = [];
  for (const line of lines) {
    const m = /^- (.+)$/.exec(line);
    // The block ends the prompt; anything else after it means it isn't ours.
    if (!m?.[1]) return { text: full, skills: [] };
    skills.push(m[1]);
  }
  return skills.length > 0 ? { text, skills } : { text: full, skills: [] };
}
