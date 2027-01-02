import { prefersReducedMotion } from "./transcript-motion";

// Personal previews live outside public/ and are never imported into a build.
// The installer also imports this module directly in Node, without Vite.
const dev = import.meta.env?.DEV;
const previewCredits =
  dev && import.meta.env.MODE !== "test"
    ? import.meta.glob<string>("../dev/wallpapers.local/*.txt", {
        eager: true,
        query: "?raw",
        import: "default",
      })
    : {};
const localScenes = dev
  ? (["coffee-shop", "forest-of-light", "lotus-pond"] as const).filter(
      (id) => previewCredits[`../dev/wallpapers.local/${id}.txt`],
    )
  : [];

export const BACKGROUNDS = {
  Scenes: [
    "onyx",
    "waves",
    "sunbreak",
    "lotus-rain",
    "glade",
    "meadow",
    "village",
    "fields",
    "highlands",
    "milky-way",
    "canopy",
    "tuscany",
  ],
  Live: [
    ...localScenes,
    "koi-pond",
    "honu-lagoon",
    "cloud-drift",
    "jellyfish",
    "paper-boats",
    "moonlit",
    "fireflies",
    "claude-code",
  ],
  Pixel: ["skyline", "night-shift", "grove", "ridge", "cabin", "dunes", "aurora", "highway"],
  Worlds: [
    "crossing",
    "storm",
    "sanctuary",
    "harbor",
    "mist",
    "hollow",
    "atlantis",
    "moonrise",
    "stargaze",
    "glacier",
  ],
  Paintings: ["cypresses", "wave", "oxbow", "terrace", "ford", "island", "river", "garden"],
} as const;

export type Category = keyof typeof BACKGROUNDS;
export type Wallpaper = (typeof BACKGROUNDS)[Category][number];

// Window, panel and live ink, in dark and light. Studio keeps the default surface tokens.
export const PALETTES = {
  Studio: ["#16171c", "#27282b", "#ff7a59", "#e9ecef", "#f3f5f6", "#b23a1c"],
  Graphite: ["#111018", "#22202d", "#bc9df7", "#ede9f5", "#fbf9ff", "#67419f"],
  GitHub: ["#0a1421", "#16263a", "#6bb2ff", "#e0ecf9", "#f5faff", "#145eac"],
  "Tokyo Night": ["#16182b", "#242743", "#979aff", "#e4e6f8", "#f6f7ff", "#5044b3"],
  Nord: ["#172532", "#273a49", "#89d9f5", "#dceaf0", "#f3fafd", "#176181"],
  Gruvbox: ["#231a16", "#352820", "#f8a36a", "#f1e1ce", "#fff6e8", "#95421e"],
  "Rosé Pine": ["#271925", "#392438", "#f3a1b7", "#f6e4e9", "#fff7f9", "#a1365b"],
  Catppuccin: ["#181729", "#27263d", "#a4e6cd", "#e3e7f3", "#f8f9ff", "#1e685e"],
  Forest: ["#101f1a", "#1f3329", "#a6d994", "#deecda", "#f6fbf3", "#3a642c"],
  Ayu: ["#151a23", "#262e3b", "#ffd071", "#f2eada", "#fffbef", "#8e540d"],
  Dracula: ["#21162e", "#352341", "#ea99ee", "#f2e5f5", "#fef6ff", "#8d338a"],
  Lagoon: ["#0b2027", "#14353c", "#5ddace", "#d9eeed", "#f1fbfa", "#016962"],
  Lichen: ["#1c2015", "#2b321f", "#c6e274", "#e9eed5", "#fbfdef", "#526518"],
  Garnet: ["#251518", "#392124", "#ff8785", "#f3dfdc", "#fff6f3", "#ac3937"],
} as const;

export type Palette = keyof typeof PALETTES;
export interface Appearance {
  palette: Palette;
  wallpaper: Wallpaper;
  motion: boolean;
}
export const DEFAULT_LOOK: Appearance = { palette: "Studio", wallpaper: "onyx", motion: true };
const KEY = "gg.appearance";
const wallpapers: readonly string[] = Object.values(BACKGROUNDS).flat();

export function readAppearance(): Appearance {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!value) return DEFAULT_LOOK;
    return {
      palette:
        typeof value.palette === "string" &&
        Object.prototype.hasOwnProperty.call(PALETTES, value.palette)
          ? value.palette
          : DEFAULT_LOOK.palette,
      wallpaper: wallpapers.includes(value.wallpaper) ? value.wallpaper : DEFAULT_LOOK.wallpaper,
      motion: value.motion !== false,
    };
  } catch {
    return DEFAULT_LOOK;
  }
}

const wallpaperNames: Partial<Record<Wallpaper, string>> = {
  ...(dev && {
    "coffee-shop": "Coffee Shop",
    "forest-of-light": "Forest of Light",
    "lotus-pond": "Lotus Pond",
  }),
  "koi-pond": "Koi Pond",
  "honu-lagoon": "Honu Lagoon",
  "cloud-drift": "Cloud Drift",
  "paper-boats": "Paper Boats",
  "claude-code": "Claude Code",
  "lotus-rain": "Lotus Rain",
  highlands: "Inlet",
  tuscany: "Goldfields",
  glacier: "Dusk",
  "night-shift": "Café",
  ridge: "Sunset",
  highway: "Hillside",
  crossing: "Beacon",
  harbor: "Orchard",
  island: "Tivoli",
  garden: "Lake Nemi",
};

export function wallpaperLabel(id: Wallpaper): string {
  return wallpaperNames[id] ?? id.charAt(0).toUpperCase() + id.slice(1).replace("-", " ");
}

export function localPreviewCredit(id: Wallpaper): string | undefined {
  return dev ? previewCredits[`../dev/wallpapers.local/${id}.txt`] : undefined;
}

function artworkPath(id: Wallpaper, thumbnail = false): string {
  const directory = dev && localPreviewCredit(id) ? "/dev/wallpapers.local" : "/backgrounds";
  return `${directory}/${thumbnail ? "thumbs/" : ""}${id}`;
}

export function wallpaperImage(id: Wallpaper, thumbnail = false): string {
  if (id === "onyx" || id === "waves") return `var(--${id})`;
  return `url("${artworkPath(id, thumbnail)}.webp")`;
}

export function canAnimate(id: Wallpaper): boolean {
  return !BACKGROUNDS.Paintings.some((item) => item === id);
}

// Keep the visible frame over its poster, including a partially faded-in clip.
function keepLiveFrame(app: HTMLElement, layer: HTMLElement): void {
  const live = app.querySelector<HTMLElement>(":scope > .scene-live");
  const video = live?.querySelector("video");
  if (!live || !video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
  const style = getComputedStyle(live);
  if (style.opacity === "0") return;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d");
  if (!context) return;
  try {
    context.drawImage(video, 0, 0);
  } catch {
    // The decoder can discard a frame; the poster is still available.
    return;
  }
  const frozen = live.cloneNode(false) as HTMLElement;
  frozen.style.opacity = style.opacity;
  frozen.style.setProperty("--scene-shading", style.getPropertyValue("--scene-shading"));
  frozen.append(canvas);
  layer.append(frozen);
}

// Keep just the old artwork, not a screenshot of the chat or the picker.
function fadeWallpaper(): void {
  if (document.hidden || prefersReducedMotion()) return;
  const app = document.querySelector<HTMLElement>(".app");
  if (!app?.getAnimations || !document.documentElement.dataset.wallpaper) return;
  const old = getComputedStyle(app, "::after");
  const layer = document.createElement("div");
  layer.className = "scene-out";
  layer.setAttribute("aria-hidden", "true");
  layer.style.backgroundImage = old.backgroundImage;
  layer.style.transform = old.transform;
  keepLiveFrame(app, layer);
  // On a quick reversal, earlier fades finish above the new one.
  app.prepend(layer);
  const [fade] = layer.getAnimations();
  if (!fade) layer.remove();
  else fade.onfinish = fade.oncancel = () => layer.remove();
}

let pending: HTMLImageElement | undefined;

function paint(look: Appearance): void {
  pending = undefined;
  const { wallpaper } = look;
  const current = document.documentElement.dataset.wallpaper;
  if (
    current &&
    current !== wallpaper &&
    wallpaper !== "onyx" &&
    wallpaper !== "waves" &&
    typeof Image.prototype.decode === "function"
  ) {
    const image = new Image();
    pending = image;
    image.src = `${artworkPath(wallpaper)}.webp`;
    void image.decode().then(
      () => {
        if (pending !== image) return;
        pending = undefined;
        paintReady(look);
      },
      () => {
        if (pending !== image) return;
        pending = undefined;
        paintReady({ ...look, wallpaper: DEFAULT_LOOK.wallpaper });
      },
    );
    return;
  }
  paintReady(look);
}

function paintReady({ palette, wallpaper, motion }: Appearance): void {
  const { style, dataset } = document.documentElement;
  if (
    dataset.wallpaper !== wallpaper ||
    (dataset.palette ?? "Studio") !== palette ||
    (dataset.live && !motion)
  ) {
    fadeWallpaper();
  }
  if (palette === "Studio") delete dataset.palette;
  else dataset.palette = palette;
  PALETTES[palette].forEach((color, i) => {
    const token = `--look-${["base", "panel", "heat"][i % 3]}-${i < 3 ? "dark" : "light"}`;
    if (palette === "Studio") style.removeProperty(token);
    else style.setProperty(token, color);
  });
  dataset.wallpaper = wallpaper;
  style.setProperty("--wallpaper", wallpaperImage(wallpaper));
  const live = BACKGROUNDS.Live.some((id) => id === wallpaper);
  if (motion && !live && canAnimate(wallpaper)) dataset.drift = "";
  else delete dataset.drift;
  if (motion && live) dataset.live = wallpaper;
  else delete dataset.live;
  for (const notify of motionListeners) notify();
}

const motionListeners = new Set<() => void>();

export function subscribeWallpaperMotion(notify: () => void): () => void {
  motionListeners.add(notify);
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  reduced?.addEventListener?.("change", notify);
  return () => {
    motionListeners.delete(notify);
    reduced?.removeEventListener?.("change", notify);
  };
}

export function readWallpaperMotion(): string | null {
  if (prefersReducedMotion()) return null;
  const { live, drift } = document.documentElement.dataset;
  if (drift !== undefined) return "drift";
  const id = BACKGROUNDS.Live.find((item) => item === live);
  return id ? `${artworkPath(id)}.mp4` : null;
}

let saved: Appearance | undefined;
let previewing = false;

export function currentAppearance(): Appearance {
  return saved ?? readAppearance();
}

// The window can grow before the webview has painted its next frame.
export function installWindowBacking(paint: (color: string) => Promise<void>): () => void {
  const root = document.documentElement;
  let last: string | undefined;
  const sync = () => {
    const color = getComputedStyle(root).getPropertyValue("--window-backing").trim();
    if (!color || color === last) return;
    last = color;
    void paint(color).catch(() => {
      if (last === color) last = undefined;
    });
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(root, { attributeFilter: ["data-theme", "data-palette"] });
  return () => observer.disconnect();
}

export function installAppearance(): () => void {
  const sync = (): void => {
    saved = readAppearance();
    if (!previewing) paint(saved);
  };
  sync();
  const onStorage = (event: StorageEvent): void => {
    if (event.key === KEY || event.key === null) sync();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    pending = undefined;
    window.removeEventListener("storage", onStorage);
  };
}

export function previewAppearance(look?: Appearance): void {
  previewing = !!look;
  paint(look ?? currentAppearance());
}

export function saveAppearance(look: Appearance): void {
  saved = look;
  try {
    localStorage.setItem(KEY, JSON.stringify(look));
  } catch {
    // Keep this window's choice when storage isn't available.
  }
  paint(look);
}
