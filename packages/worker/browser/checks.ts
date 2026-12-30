/** What holds on every screen of the site, whatever it looks like: it fits, and one can read it and hit what is on it. */
import type { Page } from "playwright";
import { drawn } from "./browser.ts";

/** Waits until what comes up with a movement is where it belongs. */
export async function settled(page: Page): Promise<void> {
  await drawn(page); // An open menu gets its place before a picture (layMenu in pages/script/card.browser.ts).
  await Promise.all(page.frames().map((frame) => frame.evaluate(still)));
}
async function still(): Promise<void> {
  // What goes with the scrolling of something (the shade at the edge of a long thread) ends when its reader does.
  const moving = document
    .getAnimations()
    .filter(
      ({ effect, timeline }) =>
        timeline instanceof DocumentTimeline && effect?.getComputedTiming().endTime !== Infinity,
    );
  await Promise.allSettled(moving.map(({ finished }) => finished));
}

/** Runs in the page: whether one has to scroll sideways. */
function tooWide(): string[] {
  const { scrollWidth, clientWidth } = document.documentElement;
  return scrollWidth > clientWidth ? [`is ${scrollWidth} px wide where ${clientWidth} are to be seen`] : [];
}

/** Runs in the page: what a finger would miss, which hits a place about 40 px wide and high. */
function tooSmall(): string[] {
  const missed = [];
  // A link in a sentence is as high as its line. The last ones are not to be hit now, or only by our scripts.
  const all =
    `:is(a[href]:not(:is(p, .md li) a), button, summary, select, textarea, input:not([type=hidden], [type=file]))
    :not(:disabled, [aria-disabled=true], [tabindex="-1"], [inert] *)`.replace(/\)\s+:not/, "):not");
  const nameOf = ({ tagName, className, ariaLabel, textContent }: Element) =>
    `${tagName}.${className} "${(ariaLabel ?? textContent ?? "").trim().slice(0, 60)}"`;
  for (const target of document.querySelectorAll<HTMLElement>(all)) {
    if (!target.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    target.scrollIntoView({ block: "center", inline: "center" });
    const { x, y, width, height } = target.getBoundingClientRect();
    const [midX, midY] = [x + width / 2, y + height / 2];
    /** What is there instead of the target. */
    const other = (right: number, down: number): string | undefined => {
      const at = document.elementFromPoint(midX + right, midY + down);
      if (!at) return "nothing";
      const row = at.closest("tr[data-row]"); // which is a link as a whole
      // The shade just above a sheet is its grip too: a press there closes the sheet, and a finger pulls it from there
      // (ui/frame/sheets.browser.ts).
      const isGrip = target.matches(".grab") && at.matches(".shade");
      const isHit =
        target.contains(at) || at.closest("label")?.control === target || row?.querySelector("a") === target || isGrip;
      // The line that says what was done goes by itself, and a card with the next press.
      const isAbove = at.closest("[role=status]") || (at.closest(".pop") && !target.closest(".pop"));
      return isHit || isAbove ? undefined : nameOf(at);
    };
    /** How far from its middle it is the target still, towards one side: what it has around it need not be even. */
    const reach = (right: number, down: number): number => {
      let far = 0;
      while (far < 40 && !other(right * (far + 1), down * (far + 1))) far++;
      return far;
    };
    const there = other(-19, 0) ?? other(19, 0) ?? other(0, -19) ?? other(0, 19);
    const isWide = () => reach(-1, 0) + reach(1, 0) >= 38;
    const isHigh = () => reach(0, -1) + reach(0, 1) >= 38;
    if (there && !(isWide() && isHigh()))
      missed.push(`${nameOf(target)} is ${width | 0} x ${height | 0} px, and a finger hits ${there}`);
  }
  return missed;
}

/** Runs in the page: text that is too much like what is behind it (WCAG 2.2, 1.4.3). */
function tooFaint(): string[] {
  const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  /** Paints over what is there, and gives how light it is then, from 0 to 1. */
  const paint = (colour: string, opacity = 1): number => {
    pixel.globalAlpha = opacity;
    pixel.fillStyle = colour;
    pixel.fillRect(0, 0, 1, 1);
    const [red, green, blue] = Array.from(pixel.getImageData(0, 0, 1, 1).data, (value) => {
      const part = value / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };

  const faint = new Set<string>();
  const isDark = matchMedia("(prefers-color-scheme: dark)").matches;
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const words = texts.currentNode.textContent!.trim();
    const element = texts.currentNode.parentElement!;
    if (!/[\p{L}\p{N}]/u.test(words) || element.closest(":disabled, [aria-disabled=true], option")) continue;
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const around = [];
    for (let at: Element | null = element; at; at = at.parentElement) around.unshift(getComputedStyle(at));
    let behind = paint(isDark ? "black" : "white");
    for (const { backgroundColor } of around) behind = paint(backgroundColor);
    const { color, fontSize, fontWeight } = around.at(-1)!;
    const text = paint(
      color,
      around.reduce((opacity, style) => opacity * Number(style.opacity), 1),
    );
    const contrast = (Math.max(text, behind) + 0.05) / (Math.min(text, behind) + 0.05);
    const isLarge = Number.parseFloat(fontSize) >= (Number(fontWeight) >= 700 ? 18.66 : 24);
    if (contrast < (isLarge ? 3 : 4.5))
      faint.add(`"${words}" has a contrast of ${contrast.toFixed(1)} in the ${isDark ? "dark" : "light"}`);
  }
  return [...faint];
}

/** Of what a screen reader says, the controls that it can only call "button" or "link". */
function nameless(heard: string): string[] {
  const lines = heard.matchAll(/^\s*- (button|checkbox|link|textbox|searchbox|combobox|radio|img)(?: \[.*\])*:?$/gm);
  return Array.from(lines, ([, kind]) => `there is a ${kind} without a name`);
}

/** What is wrong on the screen that a window shows, whatever it looks like. */
export async function problems(page: Page, { byFinger }: { byFinger: boolean }): Promise<string[]> {
  await settled(page);
  const found = (await Promise.all(page.frames().map((frame) => frame.evaluate(tooWide)))).flat();
  // What is in the frame of an editor is the work of others.
  const own = new URL(page.url()).pathname.endsWith("/edit") ? [page.mainFrame()] : page.frames();
  for (const frame of own) {
    found.push(...nameless(await frame.locator("body").ariaSnapshot()));
    if (byFinger) found.push(...(await frame.evaluate(tooSmall)));
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      found.push(...(await frame.evaluate(tooFaint)));
    }
  }
  return found;
}
