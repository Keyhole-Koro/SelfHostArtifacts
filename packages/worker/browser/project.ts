/** What the tests of a project's screen have in common: a project to look at, and the names of what is on its screen. */
import type { FrontStep } from "@rolltop/shared";
import type { Locator, Page } from "playwright";
import { signedJson } from "../test/support/helpers.ts";
import { answered, hold, TABLET } from "./browser.ts";
import { agent, issue, published } from "./seed.ts";

export const UPRIGHT = { ...TABLET, viewport: { width: 834, height: 1194 } };

export const send = async (path: string, body: object) => {
  const answer = await signedJson(await agent(), "POST", `/api/v1${path}`, body);
  if (!answer.ok) throw new Error(await answer.text());
  return answer.json() as any;
};

/** A project of this name with a few issues, one of which asks something, and a page. */
export async function project(name: string, key: string): Promise<void> {
  const at = { project: name, key };
  await issue("Repair the crane", { ...at, state: "in_progress" });
  await issue("Paint the pier", { ...at, state: "todo" });
  await issue("Which rope?", { ...at, decision: "Hemp or steel?", choices: ["Hemp", "Steel"], recommended: "Steel" });
  await issue("Count the boats", { ...at, state: "done" });
  await published("Map of the harbour", "# Map\n\nEast is right.", { project: name });
}

/** An agent changes the front of a project: because it was asked to, or by itself. */
export const change = (project: string, base: number, steps: FrontStep[], more: object = {}) =>
  send("/fronts", { project, base, steps, what: "The questions at the right", why: "They come first", ...more });
export const asked = { asked: "Do that, please" };
export const askAtTheRight: FrontStep[] = [{ put: { id: "ask" }, in: "right" }];

/** The projects at the edge, which are a sheet on a phone, the bar that is there instead, and the places of a project. */
export const rail = (page: Page) => page.getByRole("navigation", { name: "Projects" });
export const dock = (page: Page) => page.getByRole("navigation", { name: "Main places" });
export const places = (page: Page) => page.getByRole("navigation", { name: "In this project" });
export const centre = (page: Page) => page.getByRole("main");
export const left = (page: Page) => page.getByRole("complementary", { name: "Left pane" });
export const right = (page: Page) => page.getByRole("complementary", { name: "Right pane" });
/** The issue that is open beside the lists. */
export const beside = (page: Page, key: string) => page.getByRole("complementary", { name: key });
export const panel = (page: Page) => page.getByRole("region", { name: "Change this screen" });
export const bar = (page: Page, name: string) => page.getByRole("group", { name });
/** The line that says what was just done. */
export const said = (page: Page) => page.getByRole("status");
export const press = (where: Page | Locator, name: string) => where.getByRole("button", { name, exact: true }).click();
/** Takes one of the choices that a question has. They are numbered, and one may be recommended. */
export const choose = (where: Page | Locator, choice: string) =>
  where.getByRole("button", { name: new RegExp(`^\\d ${choice}`) }).click();
export const follow = (where: Page | Locator, name: string | RegExp) => where.getByRole("link", { name }).click();
export const heading = (page: Page, name: string) => centre(page).getByRole("heading", { name });
export const blocks = (pane: Locator) => pane.getByRole("heading", { level: 2 });
/** The field in which one searches a full list, and what is in the list then. */
export const search = (page: Page) => centre(page).getByRole("searchbox");
export const titles = (page: Page) => centre(page).locator("[data-block=all] .row .w").allTextContents();

/** Goes to a page whose style comes last. Safari does not wait for that before it runs the scripts. */
export async function withLateStyle(page: Page, go: () => Promise<unknown>): Promise<void> {
  const goOn = await hold(page, /\/site\.css/);
  await Promise.all([answered(page, /\/frame\.js/).then(goOn), go()]);
}

/** The middle of something. */
export async function place(what: Locator): Promise<{ x: number; y: number }> {
  const { x, y, width, height } = (await what.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
}

/** Pulls something with the mouse, which the scripts take like a finger. */
export async function pull(what: Locator, right: number, down: number): Promise<void> {
  const { mouse } = what.page();
  const { x, y } = await place(what);
  await mouse.move(x, y);
  await mouse.down();
  await mouse.move(x + right, y + down, { steps: 8 });
  await mouse.up();
}

/** What a finger does, in steps. Playwright itself can only tap, and only Chromium can be told of more. */
export async function finger(page: Page) {
  const screen = await page.context().newCDPSession(page);
  const say = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
    screen.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  return {
    put: (at: { x: number; y: number }) => say("touchStart", at),
    async move(from: { x: number; y: number }, to: { x: number; y: number }) {
      for (let step = 1; step <= 8; step++)
        await say("touchMove", {
          x: from.x + ((to.x - from.x) * step) / 8,
          y: from.y + ((to.y - from.y) * step) / 8,
        });
    },
    lift: () => say("touchEnd"),
  };
}
