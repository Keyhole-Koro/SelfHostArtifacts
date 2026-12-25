import type { FrontBlock, Region, Shape } from "@artifact/shared";
import { type Html, raw } from "../ui/html.ts";

// A shape as a small drawing of the screen that it makes: 64 × 48, with the rail at the left as on every screen.

const SHEET = { top: 8, bottom: 45, left: 8, right: 61 };

/** A line of text, or whatever is as long. */
const line = (from: number, to: number, y: number, colour = "ink-3", thick = 1.5): string =>
  to > from
    ? `<rect x="${from}" y="${y}" width="${to - from}" height="${thick}" rx="${thick / 2}" fill="var(--${colour})"/>`
    : "";

const lines = (from: number, to: number, top: number, bottom: number, many: number): string =>
  Array.from({ length: many }, (_, i) => top + i * 4.2)
    .filter((y) => y < bottom)
    .map((y) => line(from, to, y))
    .join("");

export function mini({ frame }: Shape): Html {
  const has = (region: Region) => !!frame[region]?.length;
  const left = has("left") ? 19 : SHEET.left;
  const right = has("right") ? 46 : SHEET.right;
  const bottom = has("footer") ? 40 : SHEET.bottom;
  const sheet = (x: number, width: number, height: number) =>
    `<rect x="${x}" y="${SHEET.top}" width="${width}" height="${height}" rx="2.5" fill="var(--paper)"/>`;
  return raw(
    `<svg class="mini" width="64" height="48" viewBox="0 0 64 48" aria-hidden="true"><rect x=".5" y=".5" width="63" height="47" rx="6.5" fill="var(--ground)" stroke="var(--line)"/>${[
      9, 14, 19,
    ]
      .map((y) => `<circle cx="4.2" cy="${y}" r="1.1" fill="var(--ink-3)"/>`)
      .join("")}${line(left, left + 9, 4, "ink-2")}${has("header") ? line(left + 12, left + 20, 4) : ""}${
      has("left") ? lines(8, 16, 10, bottom - 2, 7) : ""
    }${sheet(left, right - left, bottom - SHEET.top)}${centre(frame.centre ?? [], left + 3.5, right - 3.5, bottom)}${
      has("right") ? sheet(48, 13, Math.min(bottom - SHEET.top, 22)) + lines(50, 59, 11.5, bottom - 2, 4) : ""
    }${has("footer") ? line(left, left + 9, 42.5) + line(left + 12, left + 21, 42.5) : ""}</svg>`,
  );
}

function centre(blocks: readonly FrontBlock[], from: number, to: number, bottom: number): string {
  let y = SHEET.top + 3.5;
  let drawn = "";
  for (const { show } of blocks) {
    if (y > bottom - 4) break;
    if (show === "ask") {
      drawn += `<circle cx="${from + 1.2}" cy="${y + 1.2}" r="1.6" fill="var(--shu)"/>${line(from + 4.5, to, y + 0.5)}`;
      y += 5.5;
    } else if (show === "facts") {
      drawn += line(from, from + 13, y, "ink-2", 3);
      y += 6.5;
    } else {
      if (show === "page") {
        drawn += line(from, (from + to) / 2, y, "ink-2", 2.5);
        y += 6;
      }
      for (let i = 0; i < 6 && y < bottom - 3; i++, y += 4) drawn += line(from, i % 3 === 2 ? to - 5 : to, y);
      y += 2.5;
    }
  }
  return drawn;
}
