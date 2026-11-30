// The Studio's line icons (gg-app/mockups/single-window), drawn on a 24×24
// grid with a 1.75 stroke in currentColor.

const PATHS = {
  back: ["M15 5l-7 7 7 7"],
  side: [
    "M3.5 7.5a2.5 2.5 0 0 1 2.5-2.5h12a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-12a2.5 2.5 0 0 1-2.5-2.5z",
    "M9.5 5v14",
  ],
  search: ["M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0z", "M20 20l-4.5-4.5"],
  plus: ["M12 5v14M5 12h14"],
  minus: ["M5 12h14"],
  x: ["M6.5 6.5l11 11M17.5 6.5l-11 11"],
  goal: [
    "M19.5 12a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0z",
    "M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z",
  ],
  check: ["M4.5 7l2 2 3.5-3.5M4.5 15l2 2 3.5-3.5M13 8h6.5M13 16h6.5"],
  gear: [
    "M9.32 5.53L10.37 5.19L10.42 2.94L13.58 2.94L13.63 5.19L14.68 5.53L15.66 6.03L17.29 4.47L19.53 6.71L17.97 8.34L18.47 9.32L18.81 10.37L21.06 10.42L21.06 13.58L18.81 13.63L18.47 14.68L17.97 15.66L19.53 17.29L17.29 19.53L15.66 17.97L14.68 18.47L13.63 18.81L13.58 21.06L10.42 21.06L10.37 18.81L9.32 18.47L8.34 17.97L6.71 19.53L4.47 17.29L6.03 15.66L5.53 14.68L5.19 13.63L2.94 13.58L2.94 10.42L5.19 10.37L5.53 9.32L6.03 8.34L4.47 6.71L6.71 4.47L8.34 6.03z",
    "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  ],
  branch: [
    "M9 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM9 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM19 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
    "M7 8v8M17 10c0 4-10 2-10 6",
  ],
  up: ["M12 19V5M6 11l6-6 6 6"],
  chev: ["M7 10l5 5 5-5"],
  comment: ["M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"],
  frame: ["M8 3.5v17M16 3.5v17M3.5 8h17M3.5 16h17"],
  pen: ["M14.5 5.5l4 4L9 19H5v-4zM12.5 7.5l4 4"],
  term: [
    "M3.5 7.5a2.5 2.5 0 0 1 2.5-2.5h12a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-12a2.5 2.5 0 0 1-2.5-2.5z",
    "M7.5 10l2.5 2-2.5 2M12.5 14.5h4",
  ],
  key: ["M11.5 15a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z", "M10.5 12.5L19 4M16 7l2.5 2.5M14 9l2 2"],
  plane: ["M20.5 3.5L3.5 10.5l6.5 2.5 2.5 6.5zM10 13l4.5-4.5"],
  puzzle: ["M5 8h3.5a2 2 0 1 1 4 0H16v3.5a2 2 0 1 1 0 4V19H5z"],
  bolt: ["M13 3.5L5.5 13.5H12l-1 7 7.5-10H12z"],
  info: ["M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z", "M12 11v5M12 8h.01"],
  filter: ["M5 7h14M8 12h8M10.5 17h3"],
  folder: [
    "M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2H19a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z",
  ],
  list: ["M5 7h14M5 12h14M5 17h9"],
  dots: ["M6 12h.01M12 12h.01M18 12h.01"],
  pin: ["M9 4h6M10 4v5.5L7 13h10l-3-3.5V4M12 13v7"],
  clip: ["M15.5 7.5l-6.8 6.8a2 2 0 0 0 2.8 2.8l7-7a4 4 0 0 0-5.6-5.6l-7 7a6 6 0 0 0 8.5 8.5l6-6"],
  reload: ["M19 12a7 7 0 1 1-2.1-5M19 4.5V9h-4.5"],
  cursor: ["M6 4l12 7-5.5 1.5L10 18z"],
  pages: [
    "M5 5h14a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 5 5z",
    "M4 18h3.5M10.25 18h3.5M16.5 18H20",
  ],
  globe: [
    "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z",
    "M4 12h16M12 4c2.5 2.5 2.5 13.5 0 16M12 4c-2.5 2.5-2.5 13.5 0 16",
  ],
  monitor: [
    "M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 5 4.5z",
    "M9 20h6M12 16v4",
  ],
  tablet: [
    "M7.5 3.5h9a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z",
    "M11 17.5h2",
  ],
  phone: [
    "M9.5 3.5h5a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z",
    "M11 17.5h2",
  ],
  panel: [
    "M3.5 7.5a2.5 2.5 0 0 1 2.5-2.5h12a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-12a2.5 2.5 0 0 1-2.5-2.5z",
    "M14.5 5v14",
  ],
} as const satisfies Record<string, readonly string[]>;

export type StudioIconName = keyof typeof PATHS;

export function StudioIcon({
  name,
  size = 16,
  className,
}: {
  readonly name: StudioIconName;
  readonly size?: number;
  readonly className?: string;
}): React.ReactElement {
  return (
    <svg
      className={className ? `si ${className}` : "si"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
