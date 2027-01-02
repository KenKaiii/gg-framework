import { createContext, useContext } from "react";
import { Icon } from "./Icon";

export const ShowAppearanceContext = createContext<
  ((anchor?: HTMLButtonElement) => void) | undefined
>(undefined);

export function AppearanceButton({ rail = false }: { rail?: boolean }): React.ReactElement {
  const show = useContext(ShowAppearanceContext);
  return (
    <button
      type="button"
      className={rail ? "rbtn" : "cs-pill"}
      data-appearance-trigger=""
      aria-haspopup="dialog"
      title="Backgrounds and themes"
      aria-label={rail ? "Backgrounds and themes" : undefined}
      onClick={(event) => show?.(rail ? undefined : event.currentTarget)}
    >
      <Icon name="photo" />
      {!rail && "Customize"}
    </button>
  );
}
