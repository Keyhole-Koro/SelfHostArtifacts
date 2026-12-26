import { beforeAll, describe, expect, it } from "@artifact/testing";
import { D1 } from "./support/d1.ts";
import { signedFetch, uploadBlob } from "./support/helpers.ts";
import { agent, begin, front, issue, json, owner, page, send } from "./support/project.ts";
import { env } from "./support/runtime.ts";

// What an agent is told at the end of an answer about something else.

beforeAll(begin);

const wish = (project: string, text: string) => send(`/p/${project}/front/wishes`, { text });
/** Finds that nothing needs to change. */
const judge = (project: string, more: object = {}) =>
  json("POST", "/api/v1/fronts", { project, base: 0, what: "Looked at it", why: "It fits", ...more });
const list = async (query: string) => (await signedFetch(agent, "GET", `/api/v1/issues${query}`)).json() as any;
/** Makes an issue in the project, and gives what the answer says besides. */
const noteIn = async (project: string, more: object = {}): Promise<string | undefined> =>
  (await json("POST", "/api/v1/issues", { project, title: "Look at the ropes", ...more })).note;

describe("a wish that waits", () => {
  const told =
    "The user left a wish for the front of Harbor: “Put the tides first”. front_read shows it (artifact front read in a shell).";
  let key: string;
  let sheet: string;

  beforeAll(async () => {
    sheet = await page("Harbor", "Tides");
    key = await issue("Harbor", "Paint the crane", { key: "HAR" });
    await wish("Harbor", "Put the\r\ntides   first");
  });

  it("is told with every answer about its project", async () => {
    const file = `sha256:${await uploadBlob(agent, "<h1>Tides</h1>")}`;
    const set = { project: "Harbor", key: "atlas", files: { "index.html": file } };
    const manifest = { title: "Tides", entry: "index.html", files: { "index.html": file } };
    const comments = `/api/v1/issues/${key}/comments`;
    const said = await json("POST", comments, { body: "Blue?" });
    const answers = {
      "a new page": await json("POST", "/api/v1/artifacts", { ...manifest, project: "Harbor" }),
      "another version": await json("PUT", `/api/v1/artifacts/${sheet}`, manifest),
      "a set": await json("POST", "/api/v1/sets", {
        ...set,
        pages: [{ key: "map", title: "Map", entry: "index.html" }],
      }),
      "a new issue": await json("POST", "/api/v1/issues", { project: "Harbor", title: "Oil the crane" }),
      "a changed issue": await json("PATCH", `/api/v1/issues/${key}`, { state: "in_progress" }),
      "a comment": said,
      "a corrected comment": await json("PATCH", `${comments}/${said.id}`, { body: "Red?" }),
      "a list of its issues": await list("?project=Harbor"),
    };
    for (const [what, { note }] of Object.entries(answers)) expect(note, what).toBe(told);
  });

  it("is told with no other answer, and to nobody who speaks for themselves", async () => {
    expect((await list("")).note, "issues of all projects").toBeUndefined();
    expect(await noteIn("Pier", { key: "PIE" }), "another project").toBeUndefined();
    await env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id).run();
    const mine = await json("POST", `/api/v1/issues/${key}/comments`, { body: "Blue it is", as_me: true });
    expect(mine.note).toBeUndefined();
  });

  it("is cut when it is long, and told no more once somebody has dealt with it", async () => {
    const [{ wish: first }] = (await front("Harbor")).wishes;
    await wish("Harbor", "🌊".repeat(200));
    expect(await noteIn("Harbor"), "the oldest comes first").toBe(told);
    await judge("Harbor", { wish: first });
    expect(await noteIn("Harbor")).toBe(
      `The user left a wish for the front of Harbor: “${"🌊".repeat(119)}…”. front_read shows it (artifact front read in a shell).`,
    );
    const [{ wish: second }] = (await front("Harbor")).wishes;
    await judge("Harbor", { wish: second });
    expect(await noteIn("Harbor")).toBeUndefined();
  });

  it("takes nothing down with it when it cannot be read", async (t) => {
    await wish("Harbor", "Put the tides first");
    const log = t.mock.method(console, "error", () => {});
    const { batch } = D1.prototype;
    t.mock.method(D1.prototype, "batch", function (this: D1, all: { sql: string }[]) {
      const reads = all.some(({ sql }) => sql.includes("front_wishes"));
      return reads ? Promise.reject(new Error("gone")) : batch.call(this, all as never);
    });
    expect(await json("POST", "/api/v1/issues", { project: "Harbor", title: "Look" })).not.toHaveProperty("note");
    expect(log.mock.calls.map(({ arguments: [what] }) => what)).toEqual(["note"]);
  });
});

describe("a hint", () => {
  const daysLater = (project: string, days: number) =>
    env.DB.prepare("update fronts set hinted_at = strftime('%Y-%m-%dT%H:%M:%fZ', hinted_at, ?) where project = ?")
      .bind(`-${days} days`, project)
      .run();

  it("says that the other front may fit better, once in 14 days until somebody has judged it", async () => {
    await page("Mole", "Stones");
    expect((await front("Mole")).standard).toBe("read");
    const told =
      "Mole still has the front for reading that it began with, though the one for work may fit better by now. front_read tells how to judge that (artifact front read --guide in a shell).";
    expect(await noteIn("Mole", { key: "MOL" })).toBe(told);
    expect(await noteIn("Mole")).toBeUndefined();
    await daysLater("Mole", 13);
    expect(await noteIn("Mole")).toBeUndefined();
    await daysLater("Mole", 2);
    expect(await noteIn("Mole")).toBe(told);
    await daysLater("Mole", 15);
    await judge("Mole");
    expect(await noteIn("Mole")).toBeUndefined();
  });

  it("says that many questions have no choices to tap", async () => {
    await issue("Quay", "Sweep the quay", { key: "QUA" });
    await front("Quay");
    const asks = { decision: "Which broom?" };
    await noteIn("Quay", { ...asks, choices: ["Old", "New"] });
    // Nobody answers what is asked on an issue that is deleted.
    await send(`/issues/${await issue("Quay", "Buy a broom", asks)}/delete`);
    for (let n = 1; n < 5; n++) expect(await noteIn("Quay", asks), `${n} without`).toBeUndefined();
    expect(await noteIn("Quay", asks)).toMatch(/^In Quay, 5 or more questions wait for the user with no choices/);
  });

  it("waits for a change, as programs read lists all day long, and comes after a wish", async () => {
    await page("Basin", "Depths");
    await front("Basin");
    await issue("Basin", "Sound the basin", { key: "BAS" });
    await env.DB.prepare("update fronts set hinted_at = null where project = 'Basin'").run();
    expect((await list("?project=Basin")).note).toBeUndefined();
    await wish("Basin", "Fold the pages");
    expect(await noteIn("Basin")).toContain("left a wish");
    const [{ wish: n }] = (await front("Basin")).wishes;
    await send(`/p/Basin/front/wishes/${n}/delete`);
    expect(await noteIn("Basin")).toContain("Basin still has the front for reading");
  });

  it("is not for a project whose screen nobody has opened", async () => {
    await page("Buoy", "Bells");
    expect(await noteIn("Buoy", { key: "BUO" })).toBeUndefined();
  });
});
