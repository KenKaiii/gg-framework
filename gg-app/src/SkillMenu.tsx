import { useEffect, useRef } from "react";
import type { SkillInfo } from "./agent";
import { FadeText } from "./FadeText";
import { emptyMenuText, keepInputFocus, MenuEmptyRow, menuOptionId } from "./menu-rows";
import { useScrollEdges } from "./popover";
import { SolarIcon } from "./SolarIcon";

interface Props {
  skills: readonly SkillInfo[];
  /** What was typed after `$`, for the empty row. */
  query?: string;
  /** Highlighted index (driven by ↑/↓ in the input). */
  activeIndex: number;
  /** The listbox id the message box points at. */
  listId?: string;
  onSelect: (skill: SkillInfo) => void;
  onHover: (index: number) => void;
}

/**
 * Upward skill picker anchored to the chat input, opened by typing `$`. Same
 * rows as the `/` and `@` menus; a pick becomes a chip, like a file.
 */
export function SkillMenu({
  skills,
  query = "",
  activeIndex,
  listId = "composer-skills",
  onSelect,
  onHover,
}: Props): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);
  const onScroll = useScrollEdges(scrollRef, true);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    scrollRef.current
      ?.querySelector(`.skill-item[data-idx="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div className="slash-menu skill-menu">
      <div className="slash-menu-title" aria-hidden="true">
        Skills
      </div>
      <div
        ref={scrollRef}
        id={listId}
        className="pop-scroll slash-scroll"
        role="listbox"
        aria-label="Skills"
        onScroll={onScroll}
      >
        {skills.length === 0 && <MenuEmptyRow text={emptyMenuText("skills", query)} />}
        {skills.map((skill, i) => {
          const active = i === activeIndex;
          return (
            <button
              key={skill.name}
              type="button"
              id={menuOptionId(listId, i)}
              role="option"
              aria-selected={active}
              tabIndex={-1}
              data-idx={i}
              className={`slash-item skill-item${active ? " active" : ""}`}
              onMouseEnter={() => onHover(i)}
              onMouseDown={keepInputFocus}
              onClick={() => onSelect(skill)}
            >
              <span className="menu-lead">
                <SolarIcon name="skill" size={16} />
              </span>
              <FadeText className="slash-name">{skill.name}</FadeText>
              <FadeText className="slash-desc">{skill.description}</FadeText>
            </button>
          );
        })}
      </div>
    </div>
  );
}
