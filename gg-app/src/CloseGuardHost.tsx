import { useEffect, useState } from "react";
import { ackCloseGuard, answerCloseGuard, onCloseGuard, type CloseGuardPrompt } from "./agent";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { FormActions, Pill, SetNote } from "./settings-ui";

const SHOWN_TITLES = 4;

function message(prompt: CloseGuardPrompt): string {
  if (prompt.kind === "window") {
    return "This window's agent is still working. Closing it stops the agent.";
  }
  return prompt.count === 1
    ? "An agent is still working. Quitting stops it."
    : `${prompt.count} agents are still working. Quitting stops them.`;
}

/** GG's own "Quit GG Coder?" / "Close this window?" prompt, asked by Rust's close guard. */
export function CloseGuardHost(): React.ReactElement | null {
  const [prompt, setPrompt] = useState<CloseGuardPrompt | null>(null);

  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    void onCloseGuard((next) => {
      void ackCloseGuard(next.id).then((show) => {
        if (alive && show) setPrompt(next);
      });
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  if (!prompt) return null;
  const answer = (confirm: boolean): void => {
    setPrompt(null);
    void answerCloseGuard(prompt.id, confirm);
  };
  const quit = prompt.kind === "quit";
  const shown = prompt.titles.slice(0, SHOWN_TITLES);
  const more = prompt.titles.length - shown.length;
  return (
    <Modal title={quit ? "Quit GG Coder?" : "Close this window?"} onClose={() => answer(false)}>
      <SetNote>{message(prompt)}</SetNote>
      {shown.length > 0 && (
        <ul className="close-guard-list" aria-label="Still working">
          {shown.map((title, i) => (
            <li key={i}>{title}</li>
          ))}
          {more > 0 && <li>and {more} more</li>}
        </ul>
      )}
      <FormActions>
        {/* First control, so it takes initial focus: a reflexive Enter keeps the app open. */}
        <ModalDismissButton onClick={() => answer(false)}>Cancel</ModalDismissButton>
        <Pill primary onClick={() => answer(true)}>
          {quit ? "Quit" : "Close window"}
        </Pill>
      </FormActions>
    </Modal>
  );
}
