/** What cannot wait: a line of it over every screen of the owner, and all of it at home. */
import { resolve } from "node:path";
import { beforeAll, describe, it } from "@codesk/testing";
import { run, sql } from "../src/core/sql.ts";
import { browserPost } from "../test/support/helpers.ts";
import { env } from "../test/support/runtime.ts";
import { DESK, expect, open, PHONE, TABLET } from "./browser.ts";
import { problems, settled } from "./checks.ts";
import { changed, issue, type Person, person, published } from "./seed.ts";

let mika: Person;
let page: string;
let going: string;
let asking: string;
const long = "Schifffahrtsgesellschaft";

beforeAll(async () => {
  mika = await person("Mika", "root");
  page = await published("Map of the harbour", "# Map\n\nEast is right.", { project: "Harbor" });
  await issue("Which rope?", { decision: "Hemp or steel?", choices: ["Hemp", "Steel"] });
  going = await issue(`The pier of the ${long} sinks, and the water is at the lamps by now`);
  asking = await issue("The mast has a crack", { decision: `Sail home with it, or wait for the ${long}?` });
  for (const key of [going, asking])
    await browserPost(`/issues/${key}`, mika.cookie, { csrf: mika.csrf, priority: "urgent" });
});

/** Two browsers of hers ring from now on, or none. */
async function bells(ring: boolean): Promise<void> {
  await run(env.DB, sql`delete from bells`);
  for (const label of ring ? ["iPhone · Safari", `The computer of the ${long} · Firefox`] : [])
    await run(
      env.DB,
      sql`insert into bells (id, user_id, session_id, endpoint, p256dh, auth, label, lang, ahead, created_at)
        values (${label}, ${mika.userId}, 'x', ${label}, '', '', ${label}, 'en', 0, '2026-12-31T08:00:00.000Z')`,
    );
}

/** The check that has found them says how far it is: one goes on by itself, and the other one is hers. */
async function step(what: "goes" | "turn"): Promise<void> {
  const [key, says, asks] =
    what === "goes"
      ? [
          going,
          `The new pump is being tried in the ${long}. It was made less than a day ago, so it waits until 9:00`,
          null,
        ]
      : [
          asking,
          "It held for an hour. Merge the pull request",
          sql`(select id from issue_comments where asks = 1 and issue_id = i.id)`,
        ];
  await run(
    env.DB,
    sql`insert into issue_runs (project, run, issue_id, at, step, step_n, pull, asks)
      select i.project, ${what}, i.id, i.created_at, ${says}, 1, 'https://github.com/harbor/pier/pull/351', ${asks}
      from issues i join issue_trackers t on t.project = i.project where t.key || '-' || i.number = ${key}`,
  );
}

const line = (on: Awaited<ReturnType<typeof open>>) => on.locator("a.alarm-line");

describe("an alarm", () => {
  it("is over every other screen, leads home where all of them are, and is gone once it is over", async () => {
    const desk = await open(page, mika);
    await expect(line(desk)).toContainText("The mast has a crack");
    await line(desk).click();
    await expect(desk).toHaveURL(/\/$/);
    await expect(line(desk)).toHaveCount(0);
    const band = desk.getByRole("region", { name: "Urgent" });
    await expect(band.getByRole("article")).toHaveCount(2);
    await band.getByRole("link", { name: "Answer" }).click();
    await expect(desk.getByRole("heading", { name: "The mast has a crack", level: 2 })).toBeInViewport();
    await expect(line(desk)).toContainText("1 more");
  });

  for (const [size, screen] of Object.entries({ "a desk": DESK, "a tablet": TABLET, "a phone": PHONE }))
    for (const locale of ["en", "ja"])
      it(`has its place on ${size}, and can be read and pressed there (${locale})`, async () => {
        const at = await open("/", mika, { ...screen, locale });
        const wrong: string[] = [];
        for (const [name, address] of Object.entries({
          home: "/",
          page,
          issue: `/issues/${going}`,
          issues: "/p/Harbor/issues",
          writing: `/issues/${going}?edit=1`,
          settings: "/account#bells",
          hushed: "/",
          silent: "/",
          goes: "/",
          turn: "/",
        })) {
          if (name === "home") await bells(true);
          if (name === "hushed") await run(env.DB, sql`update alarms set quiet_until = '2099-01-01T08:00:00.000Z'`);
          if (name === "silent") await bells(false);
          if (name === "goes") await bells(true);
          if (name === "goes" || name === "turn") await step(name);
          await at.goto(address);
          await settled(at);
          for (const colorScheme of process.env.LOOK_AT ? (["dark", "light"] as const) : []) {
            await at.emulateMedia({ colorScheme });
            const file = `alarm-${name}-${size}-${locale}-${colorScheme}.png`.replaceAll(" ", "-");
            await at.screenshot({ path: resolve(process.env.LOOK_AT!, file) });
          }
          wrong.push(...(await problems(at, { byFinger: screen !== DESK })).map((problem) => `${name}: ${problem}`));
        }
        await run(env.DB, sql`update alarms set quiet_until = null`);
        await run(env.DB, sql`delete from issue_runs`);
        expect(wrong).toEqual([]);
      });

  it("of which the last one is over leaves no line", async () => {
    await changed(asking, { state: "done" });
    await changed(going, { state: "done" });
    await expect(line(await open(page, mika))).toHaveCount(0);
  });
});
