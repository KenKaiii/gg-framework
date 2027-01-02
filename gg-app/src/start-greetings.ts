import type { StartMode } from "./IconRail";

const byTime = {
  night: [
    "What’s keeping you up, night owl?",
    "One last idea before bed?",
    "What’s the night shift working on?",
    "Too good to leave until morning?",
    "What’s on your mind this late?",
    "Just us and the blinking cursor.",
    "Got a late-night idea?",
    "What can’t wait till tomorrow?",
  ],
  dawn: [
    "What’s the plan, early bird?",
    "Up before the inbox?",
    "What woke you up so early?",
    "First thought of the day?",
    "Coffee first, or straight into it?",
    "What’s brewing this early?",
    "A little quiet before the day starts.",
    "What’s worth getting up for?",
  ],
  morning: [
    "Morning! What’s first?",
    "What’s on your mind this morning?",
    "Sleep on anything interesting?",
    "What’s brewing today?",
    "Where should we start this morning?",
    "What would make this a good morning?",
    "What’s today’s first little win?",
    "Fresh eyes. What are we looking at?",
  ],
  afternoon: [
    "How’s the afternoon treating you?",
    "What’s on deck this afternoon?",
    "Time for a change of pace?",
    "What’s the afternoon project?",
    "Which idea gets the rest of today?",
    "Ready for round two?",
    "What would make today a win?",
    "What’s still on your list?",
  ],
  evening: [
    "What’s on your mind tonight?",
    "Winding down or just getting started?",
    "What are we up to this evening?",
    "Got a little time for a side project?",
    "What’s tonight’s big idea?",
    "What’s been on your mind all day?",
    "One more thing before calling it a day?",
    "What’s the plan for tonight?",
  ],
};

const byMode: Record<StartMode, string[]> = {
  code: [
    "What are we building?",
    "What’s the bug that got away?",
    "New idea or unfinished business?",
    "What’s one thing we could ship?",
    "Which bit of code is bugging you?",
    "What should we make work better?",
    "Got a feature in mind?",
    "What’s the next commit about?",
    "What have you been itching to build?",
    "Which rough edge should we smooth out?",
  ],
  chat: [
    "What’s on your mind?",
    "Want to think out loud?",
    "What’s your wild theory?",
    "What rabbit hole are we going down?",
    "What’s got you curious?",
    "Need a second opinion?",
    "What are you trying to untangle?",
    "Where did your mind wander?",
    "What’s the question behind the question?",
    "Tell me the messy version.",
  ],
  motion: [
    "What’s the opening shot?",
    "What should we bring to life?",
    "What’s moving in the first frame?",
    "What’s the story in ten seconds?",
    "How should the first scene feel?",
    "What’s the shot you keep picturing?",
    "What should the audience remember?",
    "Got a scene in your head?",
    "What are we putting on screen?",
    "Where does the camera take us?",
  ],
  goal: [
    "What’s the big goal?",
    "What would done look like?",
    "What’s worth the long haul?",
    "What should we aim for?",
    "What’s the next milestone?",
    "What’s the plan you keep coming back to?",
    "Where do you want to end up?",
    "What would you love to finish?",
    "What’s the one thing you want to change?",
    "What’s been on the back burner?",
  ],
  play: [
    "What’s the crew working on?",
    "What’s the mission, captain?",
    "What should we tackle together?",
    "What’s the team’s first move?",
    "What needs an extra pair of hands?",
    "What’s the brief for the crew?",
    "What should we split up?",
    "What’s the game plan?",
    "What can the team take off your plate?",
    "Where should we put the crew to work?",
  ],
};

const byDay = [
  ["A little Sunday tinkering?", "What’s on your Sunday wish list?"],
  ["How are we kicking off the week?", "What’s first this Monday?"],
  ["What’s Tuesday got for us?", "What’s on the Tuesday shortlist?"],
  ["Midweek check-in. What’s next?", "What’s on your mind this Wednesday?"],
  ["What’s the Thursday plan?", "Anything you want done by Friday?"],
  ["What would round out the week?", "What’s on the Friday menu?"],
  ["What’s the weekend project?", "A little Saturday experiment?"],
];

export function startGreetings(mode: StartMode, now: Date): string[] {
  const hour = now.getHours();
  const time =
    hour < 5 || hour >= 22
      ? "night"
      : hour < 8
        ? "dawn"
        : hour < 12
          ? "morning"
          : hour < 17
            ? "afternoon"
            : "evening";
  return [...byTime[time], ...byMode[mode], ...byDay[now.getDay()]!];
}
