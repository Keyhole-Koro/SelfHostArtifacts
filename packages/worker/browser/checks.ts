/** What holds on every screen of the site, whatever it looks like: it fits, and one can read it and hit what is on it. */
import type { Page } from "playwright";

/** Runs in the page: waits until what comes up with a movement is where it belongs. */
async function still(): Promise<void> {
  const moving = document.getAnimations().filter(({ effect }) => effect?.getComputedTiming().endTime !== Infinity);
  await Promise.allSettled(moving.map(({ finished }) => finished));
}

/** Runs in the page: whether one has to scroll sideways. */
function tooWide(): string[] {
  const { scrollWidth, clientWidth } = document.documentElement;
  return scrollWidth > clientWidth ? [`is ${scrollWidth} px wide where ${clientWidth} are to be seen`] : [];
}

/** Runs in the page: what a finger would miss, which hits a place about 32 px wide. */
function tooSmall(known: string): string[] {
  const missed = [];
  // A link in a sentence is as high as its line. The last ones are not to be hit now, or only by our scripts.
  const all = `:is(a[href]:not(p a), button, summary, select, textarea, input:not([type=hidden], [type=file]))
    :not(${known}, :disabled, [aria-disabled=true], [tabindex="-1"], [inert] *)`.replace(/\)\s+:not/, "):not");
  const nameOf = ({ tagName, className, ariaLabel, textContent }: Element) =>
    `${tagName}.${className} "${(ariaLabel ?? textContent ?? "").trim().slice(0, 60)}"`;
  for (const target of document.querySelectorAll<HTMLElement>(all)) {
    if (!target.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    target.scrollIntoView({ block: "center", inline: "center" });
    const { x, y, width, height } = target.getBoundingClientRect();
    /** What is there instead of the target. */
    const other = (right: number, down: number): string | undefined => {
      const at = document.elementFromPoint(x + width / 2 + right, y + height / 2 + down);
      if (!at) return "nothing";
      const row = at.closest("tr[data-row]"); // which is a link as a whole
      const isHit =
        target.contains(at) || at.closest("label")?.control === target || row?.querySelector("a") === target;
      // The line that says what was done goes by itself, and a card with the next press.
      const isAbove = at.closest("[role=status]") || (at.closest(".pop") && !target.closest(".pop"));
      return isHit || isAbove ? undefined : nameOf(at);
    };
    const there = other(-15.5, 0) ?? other(15.5, 0) ?? other(0, -15.5) ?? other(0, 15.5);
    if (there) missed.push(`${nameOf(target)} is ${width | 0} x ${height | 0} px, and a finger hits ${there}`);
  }
  return missed;
}

/** Runs in the page: text that is too much like what is behind it (WCAG 2.2, 1.4.3). */
function tooFaint(known: string): string[] {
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
    if (!/[\p{L}\p{N}]/u.test(words) || element.closest(`:disabled, option, ${known}`)) continue;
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
  // To do: checkboxes too. In the text of a page or an issue they have no name yet.
  const lines = heard.matchAll(/^\s*- (button|link|textbox|searchbox|combobox|radio|img)(?: \[.*\])*:?$/gm);
  return Array.from(lines, ([, kind]) => `there is a ${kind} without a name`);
}

/** Selectors of what is known to be too small or too faint. */
interface Known {
  small?: string;
  faint?: string;
}
const NOTHING = "never-there";

/** What is wrong on the screen that a window shows, whatever it looks like. */
export async function problems(
  page: Page,
  { byFinger, small = NOTHING, faint = NOTHING }: Known & { byFinger: boolean },
): Promise<string[]> {
  await Promise.all(page.frames().map((frame) => frame.evaluate(still)));
  const found = (await Promise.all(page.frames().map((frame) => frame.evaluate(tooWide)))).flat();
  // What is in the frame of an editor is the work of others.
  const own = page.url().endsWith("/edit") ? [page.mainFrame()] : page.frames();
  for (const frame of own) {
    found.push(...nameless(await frame.locator("body").ariaSnapshot()));
    if (byFinger) found.push(...(await frame.evaluate(tooSmall, small)));
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      found.push(...(await frame.evaluate(tooFaint, faint)));
    }
  }
  return found;
}
