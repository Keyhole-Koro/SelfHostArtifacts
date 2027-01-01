/** What the tests of diagrams have in common: how one is written, and what one sees of it. */
import type { Locator, Page } from "playwright";

export const block = (language: string, ...lines: string[]) => [`\`\`\`${language}`, ...lines, "```", ""].join("\n");

/** A window, a frame, or a part of one. */
export type Where = Pick<Page, "getByRole" | "getByText">;
export const diagram = (where: Where, name: string) => where.getByRole("img", { name: `Diagram: ${name}` });
export const code = (where: Where, words = /flowchart LR/) => where.getByText(words).filter({ visible: true });
/** What stands under the code that is no diagram. */
export const says = (code: Locator) =>
  code.evaluate((code) => getComputedStyle(code.closest("pre")!, "::after").content);

/** The picture that is seen now, of those for the day and for the night. */
export const seen = (picture: Locator) =>
  picture.evaluate((picture) => decodeURIComponent((picture as HTMLImageElement).currentSrc));

/** How large a diagram is beside how it was drawn, how much room it has, and whether one has to move it. */
export async function sizes(picture: Locator): Promise<{ width: number; scale: number; room: number; isCut: boolean }> {
  const found = await picture.evaluate((one) => {
    const place = one.closest("pre");
    if (!place) return undefined;
    const { scrollWidth, clientWidth: room } = place;
    const { width, naturalWidth } = one as HTMLImageElement;
    return { width, scale: width / naturalWidth, room, isCut: scrollWidth > room };
  });
  return found ?? sizes(picture); // It was drawn anew at this moment, and another one is there now.
}
