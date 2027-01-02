import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  BACKGROUNDS,
  canAnimate,
  currentAppearance,
  DEFAULT_LOOK,
  localPreviewCredit,
  PALETTES,
  previewAppearance,
  saveAppearance,
  wallpaperImage,
  wallpaperLabel,
  type Category,
  type Palette,
  type Wallpaper,
} from "./appearance";
import {
  previewColorScheme,
  readColorSchemePref,
  setColorSchemePref,
  type ColorSchemePref,
} from "./color-scheme";
import { ShowAppearanceContext } from "./AppearanceButton";
import { Icon } from "./Icon";
import { WallpaperMotion } from "./WallpaperMotion";
import { Modal } from "./Modal";
import { exitModal } from "./modal-exit";
import { ModalDismissButton } from "./modal-embed";
import { appZoom, placePopover } from "./popover";
import { Pill } from "./settings-ui";
import { useWindowScheme } from "./studio-ink";
import "./AppearancePicker.css";

const categories = Object.keys(BACKGROUNDS) as Category[];
const schemes: readonly ColorSchemePref[] = ["dark", "light", "auto"];

// Keep the stored IDs stable when the names on the two tabs differ.
const paletteNames: Record<Palette, [string, string]> = {
  Studio: ["Cinder", "Porcelain"],
  Graphite: ["Ink Bloom", "Wisteria"],
  GitHub: ["Cobalt Bay", "Blue China"],
  "Rosé Pine": ["Rosewood", "Wild Blush"],
  Lagoon: ["Deep Current", "Sea Glass"],
  Forest: ["Pine Hollow", "New Leaf"],
  Nord: ["Polar Drift", "Glacier Mist"],
  Ayu: ["Amber Arc", "Honeycomb"],
  "Tokyo Night": ["Night Ferry", "Periwinkle"],
  Gruvbox: ["Copper Kiln", "Sandstone"],
  Dracula: ["Mulberry", "Orchid Veil"],
  Catppuccin: ["Mint Static", "Opaline"],
  Lichen: ["Firefly", "Limewash"],
  Garnet: ["Red Velvet", "Apricot"],
};
const palettes = Object.keys(paletteNames) as Palette[];
const presets = [
  { wallpaper: "waves", palette: "Graphite" },
  { wallpaper: "cabin", palette: "Rosé Pine" },
  { wallpaper: "atlantis", palette: "Lagoon" },
  { wallpaper: "glade", palette: "Forest" },
] as const satisfies readonly { wallpaper: Wallpaper; palette: Palette }[];

function collectionOf(wallpaper: Wallpaper): Category {
  return categories.find((key) => BACKGROUNDS[key].some((id) => id === wallpaper)) ?? "Scenes";
}

function revealSelection(button: HTMLButtonElement | null): void {
  button?.scrollIntoView?.({ block: "nearest" });
}

function label(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1).replace("-", " ");
}

function Choices<T extends string>({
  name,
  options,
  value,
  select,
}: {
  name: string;
  options: readonly T[];
  value: T;
  select: (option: T) => void;
}): React.ReactElement {
  return (
    <div className="look-options" role="group" aria-label={name}>
      {options.map((option) => (
        <button
          type="button"
          key={option}
          aria-pressed={value === option}
          onClick={() => select(option)}
        >
          {label(option)}
        </button>
      ))}
    </div>
  );
}

// The rail remounts at width breakpoints. Keep its preview in the window instead.
export function AppearanceProvider({
  onOpen,
  children,
}: {
  onOpen: () => void;
  children: ReactNode;
}): React.ReactElement {
  const [picker, setPicker] = useState<{ anchor?: HTMLButtonElement } | null>(null);
  const show = useCallback(
    (anchor?: HTMLButtonElement) => {
      onOpen();
      setPicker({ anchor });
    },
    [onOpen],
  );
  return (
    <ShowAppearanceContext.Provider value={show}>
      <WallpaperMotion />
      {children}
      {picker && <AppearancePicker anchor={picker.anchor} onClose={() => setPicker(null)} />}
    </ShowAppearanceContext.Provider>
  );
}

function AppearancePicker({
  anchor,
  onClose,
}: {
  anchor?: HTMLButtonElement;
  onClose: () => void;
}): React.ReactElement {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [initial] = useState(() => ({ look: currentAppearance(), scheme: readColorSchemePref() }));
  const [look, setLook] = useState(initial.look);
  const [scheme, setScheme] = useState(initial.scheme);
  const [themes, setThemes] = useState(false);
  const [category, setCategory] = useState(() => collectionOf(look.wallpaper));
  const windowScheme = useWindowScheme();
  const activeScheme = scheme === "auto" ? windowScheme : scheme;
  const light = activeScheme === "light";
  const moving = canAnimate(look.wallpaper);

  useLayoutEffect(() => {
    const panel = dialogRef.current;
    if (!anchor || !panel) return;
    const position = (): void => {
      const rect = anchor.getBoundingClientRect();
      // Choose by the available space, not the picker's already constrained height.
      const side = rect.top + rect.bottom < window.innerHeight ? "below" : "above";
      const place = placePopover(
        rect,
        { width: panel.offsetWidth, height: panel.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
        { side, align: "end", zoom: appZoom() },
      );
      panel.dataset.side = place.side;
      panel.style.left = `${place.left}px`;
      panel.style.setProperty("--pop-edge", `${place.edge}px`);
      panel.style.setProperty("--pop-room", `${place.room}px`);
    };
    position();
    const scroll = anchor.closest(".settings-scroll");
    scroll?.addEventListener("scroll", position);
    scroll?.addEventListener("animationend", position);
    window.addEventListener("resize", position);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
    if (scroll) observer?.observe(scroll);
    observer?.observe(anchor);
    return () => {
      observer?.disconnect();
      scroll?.removeEventListener("scroll", position);
      scroll?.removeEventListener("animationend", position);
      window.removeEventListener("resize", position);
    };
  }, [anchor]);

  useLayoutEffect(() => {
    previewAppearance(look);
    previewColorScheme(scheme);
  }, [look, scheme]);
  useLayoutEffect(
    () => () => {
      previewAppearance();
      previewColorScheme();
    },
    [],
  );

  const apply = (): void => {
    if (look !== initial.look) {
      // A second window may have saved a different part of the look during preview.
      const latest = currentAppearance();
      saveAppearance({
        palette: look.palette === initial.look.palette ? latest.palette : look.palette,
        wallpaper: look.wallpaper === initial.look.wallpaper ? latest.wallpaper : look.wallpaper,
        motion: look.motion === initial.look.motion ? latest.motion : look.motion,
      });
    }
    if (scheme !== initial.scheme) setColorSchemePref(scheme);
    exitModal(dialogRef.current, onClose);
  };
  return (
    <Modal
      title="Backgrounds and themes"
      className="appearance-picker"
      dialogRef={dialogRef}
      hideHeader
      onClose={onClose}
      onOutsideClick={(event) => {
        // Only the trigger would reopen the picker; mode buttons still need this click.
        if (event.target instanceof Element && event.target.closest("[data-appearance-trigger]")) {
          event.stopPropagation();
        }
        apply();
      }}
    >
      <div className="look-switch" role="group" aria-label="Customize">
        <button
          type="button"
          data-modal-initial-focus=""
          aria-pressed={!themes}
          onClick={() => setThemes(false)}
        >
          <Icon name="photo" />
          Backgrounds
        </button>
        <button type="button" aria-pressed={themes} onClick={() => setThemes(true)}>
          <Icon name="appearance" />
          Themes
        </button>
      </div>
      {themes ? (
        <>
          <Choices name="Color scheme" options={schemes} value={scheme} select={setScheme} />
          <div className="look-presets" role="group" aria-label="Theme presets">
            {presets.map(({ wallpaper, palette }) => (
              <button
                key={wallpaper}
                type="button"
                aria-pressed={look.palette === palette && look.wallpaper === wallpaper}
                onClick={() => {
                  setLook({ ...look, palette, wallpaper });
                  setCategory(collectionOf(wallpaper));
                }}
              >
                <span
                  aria-hidden="true"
                  data-preview={wallpaper}
                  style={{ backgroundImage: wallpaperImage(wallpaper, true) }}
                />
                {wallpaperLabel(wallpaper)}
              </button>
            ))}
          </div>
          <div className="look-palettes" role="group" aria-label="Color palette">
            {palettes.map((id) => {
              const colors = PALETTES[id];
              const selected = look.palette === id;
              return (
                <button
                  key={id}
                  ref={selected ? revealSelection : undefined}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setLook({ ...look, palette: id })}
                >
                  <span
                    aria-hidden="true"
                    style={
                      {
                        "--swatch-base": colors[light ? 3 : 0],
                        "--swatch-accent": colors[light ? 5 : 2],
                      } as CSSProperties
                    }
                  />
                  {paletteNames[id][light ? 1 : 0]}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <Choices name="Collections" options={categories} value={category} select={setCategory} />
          <div className="look-grid" role="group" aria-label={category} key={category}>
            {BACKGROUNDS[category].map((id) => (
              <button
                key={id}
                type="button"
                title={localPreviewCredit(id)}
                aria-pressed={look.wallpaper === id}
                onClick={() => setLook({ ...look, wallpaper: id })}
              >
                <span
                  className="look-tile"
                  data-preview={id}
                  style={{ backgroundImage: wallpaperImage(id, true) }}
                  aria-hidden="true"
                >
                  {canAnimate(id) && look.motion && <Icon name="play" size={9} />}
                  {look.wallpaper === id && <Icon name="check" size={11} />}
                </span>
                {wallpaperLabel(id)}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="look-actions">
        <Pill
          onClick={() => {
            setLook(DEFAULT_LOOK);
            setScheme("dark");
            setCategory("Scenes");
          }}
        >
          <Icon name="restore" />
          Restore defaults
        </Pill>
        {!themes && (
          <Pill
            className="look-shuffle"
            aria-label="Shuffle backgrounds"
            title={`Shuffle ${category}`}
            onClick={() => {
              const choices = BACKGROUNDS[category].filter((id) => id !== look.wallpaper);
              const wallpaper = choices[Math.floor(Math.random() * choices.length)];
              if (wallpaper) setLook({ ...look, wallpaper });
            }}
          >
            <Icon name="reload" size={14} />
          </Pill>
        )}
        {moving && !themes && (
          <Pill
            className="look-motion"
            aria-label="Animate background"
            aria-pressed={look.motion}
            title={look.motion ? "Pause background" : "Animate background"}
            onClick={() => setLook({ ...look, motion: !look.motion })}
          >
            <Icon name={look.motion ? "pause" : "play"} size={12} />
          </Pill>
        )}
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill primary onClick={apply}>
          Apply
        </Pill>
      </div>
    </Modal>
  );
}
