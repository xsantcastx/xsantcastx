// One line-icon set, 24px grid, 2px stroke, currentColor. Replaces emoji in the interface.
const paths = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  practice: "M4 5a2 2 0 0 1 2-2h12v15H6a2 2 0 0 0-2 2zm0 15a2 2 0 0 0 2 2h12v-4M8 7h6",
  exam: "M9 3h6v3H9zM7 4.5H5v16.5h14V4.5h-2M8.5 12l2 2 4-4M8.5 17.5h7",
  me: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0",
  check: "M5 12.5 10 17.5 19 7",
  close: "M6 6l12 12M18 6 6 18",
  flame: "M12 22c4 0 7-2.8 7-7 0-4-3-6.5-4-10-2.5 2-3 4-3 6-1.2-1-2-2.3-2-4-2.5 2-5 5-5 8 0 4.2 3 7 7 7z",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a3 3 0 0 0 4 3M16 6h4v1a3 3 0 0 1-4 3M12 13v4M8 21h8M9 17h6",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z",
  arrowRight: "M5 12h14M13 6l6 6-6 6",
  chevL: "M15 5l-7 7 7 7",
  chevR: "M9 5l7 7-7 7",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v4.5l3 2",
  sound: "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.5a8 8 0 0 1 0 11",
  mute: "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 24, label }: { name: IconName; size?: number; label?: string }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <path d={paths[name]} />
    </svg>
  );
}
