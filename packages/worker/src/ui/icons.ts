import type { PROJECT_SIGNS } from "@codesk/shared";
import { type Html, raw } from "./html.ts";

// All drawn on 24 × 24 with lines of the same width. That width stays at 1.6 px, however large the icon is.

const ICONS = {
  back: '<path d="m14 6.5-5.5 5.5 5.5 5.5"/>',
  bell: '<path d="M6 16.5h12c-1.2-1.2-1.6-2.4-1.6-5.5a4.4 4.4 0 0 0-8.8 0c0 3.1-.4 4.3-1.6 5.5zM10.2 19.5a2 2 0 0 0 3.6 0M12 4.5v2"/>',
  bin: '<path d="M5 7.5h14M10 7.5V5h4v2.5M7 7.5l.8 12h8.4l.8-12"/>',
  blocks:
    '<rect x="4" y="4" width="7" height="9" rx="1.8"/><rect x="4" y="16" width="7" height="4" rx="1.4"/><rect x="14" y="4" width="6" height="4" rx="1.4"/><rect x="14" y="11" width="6" height="9" rx="1.8"/>',
  bold: '<path d="M8 5.5h4.9a3.1 3.1 0 0 1 0 6.3H8zM8 11.8h5.6a3.35 3.35 0 0 1 0 6.7H8z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  close: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
  computer: '<rect x="5" y="5.5" width="14" height="9.5" rx="1.8"/><path d="M2.8 18.5h18.4"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V7A2.5 2.5 0 0 0 13 4.5H7A2.5 2.5 0 0 0 4.5 7v6A2.5 2.5 0 0 0 7 15.5h1.5"/>',
  dock: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="m15.5 15-6-6M9.5 13.5V9H14"/>',
  dots: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>',
  down: '<path d="m6.5 10 5.5 5.5 5.5-5.5"/>',
  download: '<path d="M12 4.5v10.5M7.3 10.5 12 15.2l4.7-4.7M5 19.5h14"/>',
  field: '<path d="M4.5 18.5h15M7.5 5.5h4M9.5 5.5V14M7.5 14h4"/>',
  find: '<circle cx="11" cy="11" r="6.25"/><path d="m20 20-4.5-4.5"/>',
  flag: '<path d="M6 20.5V4.2M6 5h11.2l-2.6 4 2.6 4H6"/>',
  float:
    '<path d="M20 9.5v-2A2.5 2.5 0 0 0 17.5 5h-11A2.5 2.5 0 0 0 4 7.5v9A2.5 2.5 0 0 0 6.5 19h2"/><rect x="11.5" y="12.5" width="9" height="7" rx="1.8"/>',
  front:
    '<path d="M4 8.5V4h4.5M15.5 4H20v4.5M20 15.5V20h-4.5M8.5 20H4v-4.5"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
  grip: '<path d="M9 7h.01M15 7h.01M9 12h.01M15 12h.01M9 17h.01M15 17h.01"/>',
  hand: '<path d="M9 11.5V5.6a1.6 1.6 0 0 1 3.2 0v5.2M12.2 10.6a1.6 1.6 0 0 1 3.1 0v.9M15.3 11.3a1.6 1.6 0 0 1 3.2.3v3.2a5.2 5.2 0 0 1-5.2 5.2h-.9a5.2 5.2 0 0 1-4-1.9l-3-3.7a1.55 1.55 0 0 1 2.3-2L9 13.6"/>',
  home: '<path d="M4 10.7 12 4l8 6.7V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/>',
  issues: '<rect x="4.5" y="4.5" width="15" height="15" rx="4"/><path d="m8.6 12.2 2.4 2.4 4.6-5"/>',
  italic: '<path d="M10.5 5.5h6M7.5 18.5h6M14 5.5l-4 13"/>',
  key: '<circle cx="8" cy="15.5" r="3.9"/><path d="m10.8 12.7 8-8M15.6 7.9l2.7 2.7M12.9 10.6l1.9 1.9"/>',
  label:
    '<path d="M4.5 5.5v6.2a2 2 0 0 0 .6 1.4l6 6a2 2 0 0 0 2.8 0l5.2-5.2a2 2 0 0 0 0-2.8l-6-6a2 2 0 0 0-1.4-.6H5.5a1 1 0 0 0-1 1zM8.8 8.8h.01"/>',
  left: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M9.5 5v14"/>',
  link: '<path d="M10 14a3.6 3.6 0 0 0 5.1 0l3.3-3.3a3.6 3.6 0 0 0-5.1-5.1L12 6.9"/><path d="M14 10a3.6 3.6 0 0 0-5.1 0l-3.3 3.3a3.6 3.6 0 0 0 5.1 5.1l1.3-1.3"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  log: '<path d="M4.6 9.2A8 8 0 1 1 4 12.6"/><path d="M4.2 4.8v4.6h4.6M12 8v4.5l3 1.8"/>',
  minus: '<path d="M5.5 12h13"/>',
  move: '<path d="M5 5v6.5a3 3 0 0 0 3 3h11"/><path d="m15 10.5 4 4-4 4"/>',
  narrow: '<path d="M4.5 7h15M7.5 12h9M10.5 17h3"/>',
  next: '<path d="m10 6.5 5.5 5.5-5.5 5.5"/>',
  numbers:
    '<path d="M10.5 6.5H20M10.5 12H20M10.5 17.5H20M4.2 5.4l1.5-1v4.2M4.1 11.2a1.25 1.25 0 0 1 2.4.4c0 .9-1.4 1.4-2.4 2.4h2.6M4.2 15.8h2.3L5.2 17.3a1.2 1.2 0 1 1-1.1 1.9"/>',
  out: '<path d="M7.5 16.5l9-9M9.5 7.5h7v7"/>',
  people:
    '<circle cx="9.5" cy="8.75" r="3.4"/><path d="M3.2 19c.6-3.1 3.1-4.9 6.3-4.9s5.7 1.8 6.3 4.9M15.2 5.6a3.4 3.4 0 0 1 0 6.3M17.6 14.6c1.8.7 2.9 2.2 3.2 4.4"/>',
  phone: '<rect x="7" y="3.5" width="10" height="17" rx="2.4"/><path d="M11 17.6h2"/>',
  picture:
    '<rect x="4" y="5" width="16" height="14" rx="2.5"/><circle cx="9" cy="9.9" r="1.5"/><path d="m4.6 17.6 4.9-4.4 3 2.6 3-3 4.2 3.8"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  redo: '<path d="m15.5 5 4 4-4 4M19 9h-9a5 5 0 0 0 0 10h4.5"/>',
  right: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M14.5 5v14"/>',
  send: '<path d="M12 19V6M6.5 11.5 12 6l5.5 5.5"/>',
  settings:
    '<path d="M4 8h8.5M17.5 8H20M4 16h2.5M11.5 16H20"/><circle cx="15" cy="8" r="2.5"/><circle cx="9" cy="16" r="2.5"/>',
  share: '<path d="M12 14.5V4M8 7.5 12 4l4 3.5M7 11H5.5v9h13v-9H17"/>',
  strike:
    '<path d="M4.5 12h15M16 8.3c-.5-1.8-2-2.8-4.1-2.8-2.3 0-3.9 1.2-3.9 3 0 .9.4 1.7 1.1 2.2M8 15.6c.5 1.8 2 2.9 4.2 2.9 2.4 0 4.1-1.2 4.1-3 0-.4-.1-.8-.2-1.1"/>',
  table: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M4 10h16M10.5 10v9"/>',
  "to-center": '<path d="M4.5 6.5h15M7.5 12h9M6 17.5h12"/>',
  "to-left": '<path d="M4.5 6.5h15M4.5 12h9M4.5 17.5h12"/>',
  "to-right": '<path d="M4.5 6.5h15M10.5 12h9M7.5 17.5h12"/>',
  undo: '<path d="m8.5 5-4 4 4 4M5 9h9a5 5 0 0 1 0 10H9.5"/>',
  up: '<path d="m6.5 14 5.5-5.5 5.5 5.5"/>',
  width: '<path d="M4 5.5v13M20 5.5v13M7.5 12h9M9.7 9.3 7 12l2.7 2.7M14.3 9.3 17 12l-2.7 2.7"/>',
  write: '<path d="m5 19 .9-3.9L15.8 5.2a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2L8.9 18.1zM14 7l3 3"/>',
} as const;

/** What a project can be known by. */
const SIGNS: Record<(typeof PROJECT_SIGNS)[number], string> = {
  bars: '<path d="M5.5 19v-5M12 19V5M18.5 19v-9"/>',
  book: '<path d="M12 7c-1.6-1.3-3.9-1.8-8-1.6v12.8c4.1-.2 6.4.3 8 1.6 1.6-1.3 3.9-1.8 8-1.6V5.4C15.9 5.2 13.6 5.7 12 7zM12 7v12.8"/>',
  box: '<path d="m4 8.3 8-4.3 8 4.3v7.4L12 20l-8-4.3z"/><path d="m4 8.3 8 4.2 8-4.2M12 12.5V20"/>',
  branch:
    '<circle cx="7" cy="6" r="2.25"/><circle cx="7" cy="18" r="2.25"/><circle cx="17" cy="8" r="2.25"/><path d="M7 8.25v7.5M17 10.25c0 3.5-10 1.5-10 5.5"/>',
  camera:
    '<path d="M4 9a1.5 1.5 0 0 1 1.5-1.5H8L9.5 5h5L16 7.5h2.5A1.5 1.5 0 0 1 20 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.25"/>',
  card: '<rect x="3.5" y="6" width="17" height="12" rx="2.5"/><path d="M3.5 10h17M7 14.5h3.5"/>',
  cart: '<path d="M3.5 5H6l1.9 10h9.6L19.5 8H6.6"/><circle cx="9.25" cy="18.75" r="1.25"/><circle cx="16.25" cy="18.75" r="1.25"/>',
  chat: '<path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4 3v-3H5.5A1.5 1.5 0 0 1 4 15.5z"/>',
  chip: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 7V4M14 7V4M10 20v-3M14 20v-3M7 10H4M7 14H4M20 10h-3M20 14h-3"/>',
  cloud: '<path d="M7.3 18.5a4.1 4.1 0 0 1-.5-8.17 5.6 5.6 0 0 1 10.85 1.42A3.42 3.42 0 0 1 17 18.5z"/>',
  code: '<path d="M8.5 7.5 4 12l4.5 4.5M15.5 7.5 20 12l-4.5 4.5M13.5 5.5l-3 13"/>',
  flask: '<path d="M10 4v5.5l-4.8 8.1A1.6 1.6 0 0 0 6.6 20h10.8a1.6 1.6 0 0 0 1.4-2.4L14 9.5V4M8.5 4h7M7.7 14.5h8.6"/>',
  globe:
    '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.3 2.3 3.4 5 3.4 8s-1.1 5.7-3.4 8c-2.3-2.3-3.4-5-3.4-8S9.7 6.3 12 4z"/>',
  heart: '<path d="M12 19.5S4 15 4 9.3a4.15 4.15 0 0 1 8-1.6 4.15 4.15 0 0 1 8 1.6c0 5.7-8 10.2-8 10.2z"/>',
  idea: '<path d="M9.5 17.5h5M10.5 20.5h3M12 3.5a6 6 0 0 0-3.7 10.7c.8.7 1.2 1.3 1.2 2.1v1.2h5v-1.2c0-.8.4-1.4 1.2-2.1A6 6 0 0 0 12 3.5z"/>',
  leaf: '<path d="M5.5 18.5C3 10.5 9 5 19.5 5c.5 10-4.5 15-12 13M4.5 20.5c1.5-5 5-8.5 9.5-10.5"/>',
  map: '<path d="m4 6.7 5-2.2 6 2.2 5-2.2v12.8l-5 2.2-6-2.2-5 2.2zM9 4.5v12.8M15 6.7v12.8"/>',
  mic: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M6 11.5a6 6 0 0 0 12 0M12 17.5v3M9 20.5h6"/>',
  music: '<path d="M9 17V6.5l10-2v10.5"/><circle cx="6.75" cy="17" r="2.25"/><circle cx="16.75" cy="15" r="2.25"/>',
  page: '<path d="M7 3.5h6.5L18 8v12.5H7z"/><path d="M13.5 3.5V8H18"/>',
  person: '<circle cx="12" cy="8.5" r="3.75"/><path d="M5 19.5c.7-3.5 3.5-5.5 7-5.5s6.3 2 7 5.5"/>',
  plane: '<path d="M20 4 4 10.5l6.5 3L13.5 20zM20 4l-9.5 9.5"/>',
  pulse: '<path d="M3 12.5h4l2.6-6.5 4.3 12 2.5-5.5H21"/>',
  robot:
    '<rect x="5" y="8.5" width="14" height="10.5" rx="2.5"/><path d="M12 8.5V5.5M9.5 13v1.5M14.5 13v1.5M2.5 12.5v3M21.5 12.5v3"/><circle cx="12" cy="4.25" r="1.25"/>',
  school: '<path d="M12 5.5 2.5 10l9.5 4.5 9.5-4.5zM6.5 12v4.3c1.5 1.5 3.3 2.2 5.5 2.2s4-.7 5.5-2.2V12M21.5 10v5"/>',
  shield: '<path d="M12 3.5 5 6v5.5c0 4.5 2.8 7.5 7 9 4.2-1.5 7-4.5 7-9V6z"/><path d="m9 11.8 2.2 2.2 3.9-4.3"/>',
  watch: '<circle cx="12" cy="13.5" r="7"/><path d="m12 13.5 2.8-2.8M10 3.5h4"/>',
};

const ALL: Record<string, string> = { ...SIGNS, ...ICONS };
export type Icon = keyof typeof ICONS | keyof typeof SIGNS;

/** An icon, in the colour of the text around it. It says nothing by itself: a button with only an icon needs a label. */
export const icon = (name: Icon, size = 22): Html =>
  raw(
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width(name, size)}" ${name === "front" ? SQUARE : ROUND} aria-hidden="true">${ALL[name]}</svg>`,
  );

const width = (name: Icon, size: number) => (((name === "grip" || name === "dots" ? 2.6 : 1.6) * 24) / size).toFixed(2);
const ROUND = 'stroke-linecap="round" stroke-linejoin="round"';
const SQUARE = 'stroke-linecap="butt" stroke-linejoin="miter"';
