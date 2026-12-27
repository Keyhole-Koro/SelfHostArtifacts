/** What people see of the conversations that work on issues: a mark in the lists, and all of it on the issue. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { app } from "../src/index.ts";
import { counted } from "./support/counted.ts";
import { createDevice, ORIGIN, signedJson, type TestDevice } from "./support/helpers.ts";
import { agent, begin, did, guest, issue, json, owner, partOf, see, send, wordsOf } from "./support/project.ts";
import { createExecutionContext, env, waitOnExecutionContext } from "./support/runtime.ts";

const DECK = "https://deck.example.com";
const HOUR = 36e5;
let desk: TestDevice;
let tower: TestDevice;
const keys: Record<string, string> = {};

/** A computer tells of a conversation: `laptop` is the one of the agent. */
async function tell(key: string, report: object, by: TestDevice = agent): Promise<void> {
  const answer = await signedJson(by, "POST", `/api/v1/issues/${key}/work`, report);
  if (!answer.ok) throw new Error(await answer.text());
}
/** As if nothing had been heard of a conversation for so many hours. */
const silentFor = (session: string, hours: number) =>
  env.DB.prepare("update issue_work set heard_at = ? where session = ?")
    .bind(new Date(Date.now() - hours * HOUR).toISOString(), session)
    .run();

const centre = async (path: string, who = owner, lang = "en") =>
  partOf((await see(path, who, { "accept-language": lang })).html, 'data-region="centre"');
/** The rows of a list or the cards of a board, as one reads them, by the title of each. */
function rows(html: string): Record<string, string> {
  const all = html.split(/<a class="row[^>]*>/).slice(1);
  return Object.fromEntries(
    all.map((row) => {
      const words = wordsOf(` >${row.split("</a>")[0]}`);
      // Among those of all projects, the sign of its project stands before a title.
      const title = Object.keys(keys).find((name) => words.includes(name)) ?? words;
      return [title, words.slice(words.indexOf(title) + title.length).trim()];
    }),
  );
}
/** What the issue itself says of them, on its own screen and beside a list: what stands in the place for it. */
function holder(html: string, key: string): string {
  const after = html.split(`data-mark-all="${key}">`)[1] ?? "";
  let open = 1;
  for (const { 0: tag, index } of after.matchAll(/<\/?div\b/g)) {
    open += tag === "<div" ? 1 : -1;
    if (!open) return after.slice(0, index);
  }
  return after;
}
const onIssue = async (title: string, who = owner, lang = "en"): Promise<string> =>
  holder(
    partOf((await see(`/issues/${keys[title]}`, who, { "accept-language": lang })).html, 'data-region="right"'),
    keys[title]!,
  );
const beside = async (title: string, who = owner): Promise<string> =>
  holder((await see(`/p/Harbor/issues?open=${keys[title]}`, who)).html, keys[title]!);
/** Which computers have a Deck in which a conversation begins. */
async function decks(of: Record<string, TestDevice | undefined>): Promise<void> {
  for (const [url, device] of Object.entries(of))
    if (device) await signedJson(device, "POST", "/api/v1/issues/deck", { url: url === "none" ? null : url });
}
const DESK_DECK = "http://desk.example:7844";
const stranger = { cookie: "", csrf: "", tag: "", userId: "" } as typeof owner;

beforeAll(async () => {
  await begin();
  [desk, tower] = [await createDevice("desk"), await createDevice("tower")];
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  const file = async (title: string, more: object = {}) => {
    keys[title] = await issue("Harbor", title, { state: "todo", ...more });
  };
  await file("Repair the crane", { state: "in_progress" });
  await file("Paint the pier");
  await file("Sweep the deck");
  await file("Order rope");
  await file("Count the boats");
  await file("Mend the nets");
  await file("Oil the winch", { state: "done" });
  await file("Scrub the hull");
  await file("Which rope?", { decision: "Hemp or steel?", choices: ["Hemp", "Steel"] });

  const crane = { name: "Mend the crane", agent: "claude", branch: "fix/har-1-crane", deck: DECK };
  await tell(keys["Repair the crane"]!, { session: "claude:crane", state: "asking", ...crane });
  await tell(keys["Paint the pier"]!, { session: "claude:pier", state: "waiting", name: "White or grey", deck: DECK });
  await tell(keys["Sweep the deck"]!, { session: "codex:deck", state: "working", agent: "codex" }, desk);
  await tell(keys["Order rope"]!, { session: "claude:rope", state: "working", name: "Rope", deck: DECK });
  await tell(keys["Order rope"]!, { session: "codex:rope", state: "waiting", name: "Chandler" }, desk);
  await tell(keys["Order rope"]!, { session: "claude:hemp", state: "idle" }, tower);
  await tell(keys["Count the boats"]!, { session: "claude:boats", state: "idle", name: "Boats" }, tower);
  await tell(keys["Mend the nets"]!, { session: "claude:nets", state: "asking", name: "Nets", deck: DECK }, tower);
  await silentFor("claude:nets", 20);
  await tell(keys["Oil the winch"]!, { session: "claude:winch", state: "working", name: "Winch", deck: DECK });
  await tell(keys["Which rope?"]!, { session: "claude:which", state: "asking", name: "Which", deck: DECK });
});

describe("the rows of a list of issues", () => {
  it("say where each is worked on: who asks loudest, then who waits, works or lies idle, and how many more", async () => {
    const list = rows(await centre("/p/Harbor/issues"));
    expect(list["Repair the crane"]).toMatch(/^laptop asks HAR-1\b/);
    expect(list["Paint the pier"]).toMatch(/^laptop awaits your reply HAR-2\b/);
    expect(list["Sweep the deck"]).toMatch(/^Working on desk HAR-3\b/);
    // Of several the one that needs the reader most, and how many others there are.
    expect(list["Order rope"]).toMatch(/^desk awaits your reply \+2 more HAR-4\b/);
    expect(list["Count the boats"]).toMatch(/^Idle on tower HAR-5\b/);
    // Nothing was heard of it for a day: nobody knows whether it still asks.
    expect(list["Mend the nets"]).toMatch(/^tower · no word since (yesterday|\d+:\d\d) HAR-6\b/);
    expect(list["Scrub the hull"]).toMatch(/^HAR-8\b/);
  });

  it("have a mark of their own, which is not that of an issue that waits for the reader, nor has its words", async () => {
    const html = await centre("/p/Harbor/issues");
    expect(rows(html)["Which rope?"]).toMatch(/^laptop asks HAR-9 Waiting for you\b/);
    const [mark] = html.split('data-mark="HAR-9">')[1]!.split("HAR-9");
    expect(mark).toContain('class="at-work asking"');
    expect(mark).not.toContain("yours");
    for (const lang of ["en", "ja"]) {
      const list = rows(await centre("/p/Harbor/issues", owner, lang));
      const marks = Object.values(list).map((row) => row.split(/ ?HAR-\d/)[0]);
      expect(marks.filter(Boolean)).toHaveLength(7);
      for (const mark of marks) expect(mark).not.toMatch(/Waiting for you|Your turn|判断待ち/);
    }
  });

  it("say it in Japanese too", async () => {
    const list = rows(await centre("/p/Harbor/issues", owner, "ja"));
    expect(Object.values(list).join("\n")).toMatch(/laptop が質問中 HAR-1/);
  });

  it("say nothing of that on an issue that is done, in the list and on the board", async () => {
    const done = rows(await centre("/p/Harbor/issues?issues.state=done"));
    expect(done["Oil the winch"]).toMatch(/^HAR-7\b/);
    const board = await centre("/p/Harbor/issues?as=board");
    expect(rows(board)["Oil the winch"]).toMatch(/^HAR-7\b/);
    expect(board).not.toContain('data-mark="HAR-7"');
  });

  it("are the cards of the board too", async () => {
    const board = rows(await centre("/p/Harbor/issues?as=board"));
    expect(board["Repair the crane"]).toMatch(/^laptop asks HAR-1\b/);
    expect(board["Order rope"]).toMatch(/^desk awaits your reply \+2 more HAR-4\b/);
    expect(board["Scrub the hull"]).toMatch(/^HAR-8\b/);
  });

  it("are those of a front and of all projects' issues too, and the lines of a table", async () => {
    expect(rows(await centre("/p/Harbor"))["Repair the crane"]).toMatch(/^laptop asks HAR-1\b/);
    expect(rows(await centre("/issues"))["Repair the crane"]).toMatch(/^laptop asks Harbor HAR-1\b/);
    await json("POST", "/api/v1/fronts", {
      project: "Harbor",
      base: 0,
      steps: [
        { put: { id: "table", show: "list", of: "issues", as: "table", fields: ["title", "key"] }, in: "centre" },
      ],
      what: "A table",
      why: "To see it",
      asked: "Do that",
    });
    const table = (await centre("/p/Harbor")).split("<table")[1]!.split("</table>")[0]!;
    const line = table.split("<tr").find((one) => one.includes("Repair the crane"))!;
    expect(wordsOf(line)).toBe("Repair the crane laptop asks HAR-1");
  });

  it("carry the colour of their project among those of other projects, for the light of a conversation that works", async () => {
    // In a project all that stands on its screen has its colour already.
    expect(await centre("/p/Harbor/issues")).toContain('<span class="marks" data-mark="HAR-3">');
    for (const path of ["/issues", "/issues?as=board"]) {
      const html = await centre(path);
      const hue = /class="tile" style="--h:(\d+)"/.exec(html)![1];
      // The place has it, which stays when what it says is put anew.
      for (const key of ["HAR-3", "HAR-1", "HAR-8"])
        expect(html, `${path} ${key}`).toContain(`<span class="marks" data-mark="${key}" style="--h:${hue}">`);
    }
  });

  it("tell somebody invited where an issue is worked on, and no more", async () => {
    const list = rows(await centre("/p/Harbor/issues", guest));
    // Whether a conversation asks, waits or works, is for the owner alone.
    expect(list["Repair the crane"]).toMatch(/^Working on laptop HAR-1\b/);
    expect(list["Paint the pier"]).toMatch(/^Working on laptop HAR-2\b/);
    expect(list["Order rope"]).toMatch(/^Working on (desk|laptop) \+2 more HAR-4\b/);
    expect(list["Count the boats"]).toMatch(/^Idle on tower HAR-5\b/);
    const { html } = await see("/p/Harbor/issues", guest);
    for (const kept of ["asks", "awaits", "Mend the crane", "claude:crane", DECK]) expect(html).not.toContain(kept);
  });

  it("are shown to nobody who is not signed in", async () => {
    for (const path of ["/p/Harbor/issues", "/p/Harbor", "/issues", "/issues/HAR-1"]) {
      const { status, html } = await see(path, stranger);
      expect(status).toBe(302);
      expect(html).not.toContain("laptop");
    }
  });
});

describe("an issue", () => {
  it("names the conversations that work on it, each with its computer, agent and branch, how it stands and since when", async () => {
    const crane = await onIssue("Repair the crane");
    expect(wordsOf(crane)).toMatch(
      /^Conversations at work Mend the crane laptop claude fix\/har-1-crane Asks since \d+:\d\d$/,
    );
    expect(wordsOf(await onIssue("Repair the crane", owner, "ja"))).toMatch(
      /^作業中の会話 Mend the crane laptop claude fix\/har-1-crane 質問中 · \d+:\d\d から$/,
    );
    // The one that needs the reader most comes first; one without a name is called by its computer.
    expect(wordsOf(await onIssue("Order rope"))).toMatch(
      /^Conversations at work Chandler desk Awaits your reply since [\d:]+ Rope laptop Working since [\d:]+ Conversation on tower Idle since [\d:]+$/,
    );
    expect(wordsOf(await onIssue("Mend the nets"))).toMatch(
      /^Conversations at work Nets tower No word since (yesterday|[\d:]+)$/,
    );
    // Beside a list it says the same.
    expect(wordsOf(await beside("Repair the crane"))).toBe(wordsOf(crane));
    expect(await onIssue("Scrub the hull")).toBe("");
    expect(await beside("Scrub the hull")).toBe("");
  });

  it("leads into the Deck of a conversation, which is not told where one comes from", async () => {
    for (const html of [await onIssue("Repair the crane"), await beside("Repair the crane")]) {
      const [link] = html.match(/<a [^>]*>/g) ?? [];
      expect(link).toContain(`href="${DECK}/#s=claude%3Acrane"`);
      expect(link).toMatch(/ rel="[^"]*\bnoreferrer\b/);
      expect(link).toContain('title="Opens in Agent Deck"');
    }
    // A conversation whose Deck is not known is named, and leads nowhere.
    const rope = await onIssue("Order rope");
    expect(rope.match(/<a [^>]*>/g)).toHaveLength(1);
    expect(rope).toContain(`href="${DECK}/#s=claude%3Arope"`);
    expect(await onIssue("Count the boats")).not.toContain("<a ");
    // Nor does one of which nothing was heard for long: its computer sleeps, or its Deck does not run.
    await decks({ none: agent });
    const nets = await onIssue("Mend the nets");
    expect(wordsOf(` >${nets}`)).toMatch(/^Conversations at work Nets tower No word since/);
    expect(nets).not.toContain("<a ");
  });

  it("names them when it is done too, though no list does", async () => {
    expect(wordsOf(await onIssue("Oil the winch"))).toMatch(/^Conversations at work Winch laptop Working since/);
  });

  it("tells somebody invited the computer, the agent, the branch and since when, and nothing else", async () => {
    for (const html of [await onIssue("Repair the crane", guest), await beside("Repair the crane", guest)]) {
      expect(wordsOf(html)).toMatch(/^Conversations at work laptop claude fix\/har-1-crane Working since \d+:\d\d$/);
      expect(html).not.toContain("<a ");
    }
    // One that asks and one that waits are both at work for them.
    expect(wordsOf(await onIssue("Paint the pier", guest))).toMatch(/^Conversations at work laptop Working since/);
    expect(wordsOf(await onIssue("Order rope", guest))).toMatch(
      /^Conversations at work (desk|laptop) Working since [\d:]+ (desk|laptop) Working since [\d:]+ tower Idle since [\d:]+$/,
    );
    for (const path of [`/issues/${keys["Repair the crane"]}`, `/p/Harbor/issues?open=${keys["Repair the crane"]}`]) {
      const { html } = await see(path, guest);
      for (const kept of ["Asks", "Awaits", "Mend the crane", "claude:crane", "claude%3Acrane", DECK, "Agent Deck"])
        expect(html, kept).not.toContain(kept);
    }
  });
});

describe("the owner", () => {
  const starts = (html: string): string[] =>
    (html.match(/<a [^>]*#s=new[^>]*>/g) ?? []).map((link) =>
      /href="([^"]*)"/.exec(link)![1]!.replaceAll("&amp;", "&"),
    );

  it("begins a conversation on an issue in the Deck of a computer that has told where its Deck is", async () => {
    const [hull, crane] = [keys["Scrub the hull"]!, keys["Repair the crane"]!];
    expect(await onIssue("Scrub the hull")).not.toContain("Agent Deck");
    await decks({ [DECK]: agent });
    for (const html of [await onIssue("Scrub the hull"), await beside("Scrub the hull")]) {
      expect(wordsOf(html)).toBe("Start in Agent Deck");
      expect(starts(html)).toEqual([`${DECK}/#s=new&issue=${hull}`]);
      expect(html).toMatch(/<a [^>]* rel="[^"]*\bnoreferrer\b/);
      // Which computer that is, and where its Deck is, is said to whoever points at it or hears it.
      expect(html).toMatch(/<a [^>]* title="laptop · deck\.example\.com"/);
    }
    expect(wordsOf(await onIssue("Scrub the hull", owner, "ja"))).toBe("Agent Deck で始める");
    // Where a conversation works on it already, another one is a quiet way under it.
    const more = await onIssue("Repair the crane");
    expect(wordsOf(more)).toMatch(/Asks since [\d:]+ Start another in Agent Deck$/);
    expect(starts(more)).toEqual([`${DECK}/#s=new&issue=${crane}`]);
    expect(more).toMatch(/<a class="more"[^>]* title="laptop · deck\.example\.com"/);
  });

  it("chooses the computer where several have a Deck, each named with the host of its Deck", async () => {
    await decks({ [DECK]: agent, [DESK_DECK]: desk });
    const html = await onIssue("Scrub the hull");
    expect(wordsOf(html)).toBe("Start in Agent Deck On which computer? desk desk.example:7844 laptop deck.example.com");
    expect(starts(html)).toEqual([`${DESK_DECK}/#s=new&issue=HAR-8`, `${DECK}/#s=new&issue=HAR-8`]);
    expect(wordsOf(await onIssue("Repair the crane"))).toMatch(
      /Start another in Agent Deck On which computer\? desk desk.example:7844 laptop deck.example.com$/,
    );
  });

  it("is not offered that on an issue that is closed, and nobody else is offered it at all", async () => {
    await decks({ [DECK]: agent, none: desk });
    expect(await onIssue("Oil the winch")).not.toContain("#s=new");
    expect(wordsOf(await onIssue("Oil the winch"))).not.toContain("Start");
    for (const title of ["Scrub the hull", "Repair the crane"]) {
      expect(await onIssue(title, guest)).not.toContain("Agent Deck");
      expect(await beside(title, guest)).not.toContain("Agent Deck");
      expect((await see(`/issues/${keys[title]}`, guest)).html).not.toContain(DECK);
    }
    // A computer that is removed offers nothing any more.
    const gone = await createDevice("gone");
    await decks({ none: agent, [DESK_DECK]: gone });
    expect(await onIssue("Scrub the hull")).toContain(DESK_DECK);
    expect((await send(`/settings/devices/${gone.id}/revoke`)).status).toBe(303);
    expect(await onIssue("Scrub the hull")).toBe("");
  });
});

describe("the computers in the settings", () => {
  /** The lines of the list, by the name of the computer. */
  const computers = async (lang = "en"): Promise<Record<string, string>> => {
    const { html } = await see("/settings/devices", owner, { "accept-language": lang });
    const lines = html.split('<ul class="items">')[1]!.split("</ul>")[0]!.split("<li>").slice(1);
    return Object.fromEntries(lines.map((line) => [/^\S+/.exec(wordsOf(` >${line}`))![0], line]));
  };

  it("say where the Deck of each is, and the owner takes that off", async () => {
    const lost = await createDevice("lost");
    await decks({ [DECK]: agent, [DESK_DECK]: lost });
    const before = await computers();
    expect(wordsOf(` >${before["laptop"]}`)).toMatch(
      /^laptop Connected \S+ Last used \S+ Agent Deck https:\/\/deck.example.com Take off/,
    );
    expect(wordsOf(` >${before["lost"]}`)).toContain("Agent Deck http://desk.example:7844 Take off the Deck of lost");
    expect(wordsOf(` >${before["desk"]}`)).not.toContain("Agent Deck");
    expect(wordsOf(` >${(await computers("ja"))["lost"]}`)).toContain(
      "Agent Deck http://desk.example:7844 Deckを外す （lost）",
    );
    // It is asked about first: no button here brings the address back, only the Deck itself.
    expect(wordsOf(` >${before["lost"]}`)).toContain("will not offer lost any more");

    const gone = await send(`/settings/devices/${lost.id}/deck/remove`);
    expect(gone).toMatchObject({ status: 303, to: `/settings/devices?${did("undecked.lost")}` });
    expect(wordsOf(partOf((await see(gone.to)).html, 'class="toast"'))).toContain("The Deck of lost was taken off");
    const after = await computers();
    expect(wordsOf(` >${after["lost"]}`)).not.toContain("Agent Deck");
    expect(wordsOf(` >${after["laptop"]}`)).toContain("Agent Deck https://deck.example.com");
    // The computer itself is as it was, and its conversations too.
    const row = await env.DB.prepare("select deck, revoked_at from devices where id = ?").bind(lost.id).first();
    expect(row).toEqual({ deck: null, revoked_at: null });
    expect(await onIssue("Scrub the hull")).toContain(`${DECK}/#s=new`);
    expect(await onIssue("Scrub the hull")).not.toContain(DESK_DECK);
  });

  it("are the owner's alone: nobody else takes a Deck off, or reads where one is", async () => {
    await decks({ [DECK]: agent });
    for (const who of [guest, stranger]) {
      const answer = await send(`/settings/devices/${agent.id}/deck/remove`, {}, who);
      expect(answer.status).not.toBe(303);
      expect((await see("/settings/devices", who)).html).not.toContain(DECK);
    }
    const row = await env.DB.prepare("select deck from devices where id = ?").bind(agent.id).first();
    expect(row).toEqual({ deck: DECK });
    await decks({ none: agent });
  });
});

describe("a screen that stays open", () => {
  const words = async (path: string, who = owner): Promise<{ pulse: string; marks: string }> =>
    JSON.parse((await see(path, who)).html);
  const marks = async (query = "", who = owner, lang = "en") => {
    const { status, html } = await see(`/issues/work${query}`, who, { "accept-language": lang });
    return { status, ...(status === 200 ? (JSON.parse(html) as Marks) : {}) } as { status: number } & Marks;
  };
  interface Marks {
    now: string;
    marks: Record<string, string>;
    whole: Record<string, string>;
  }
  /** How often a request asks the database, where a batch counts once. */
  async function asked(path: string): Promise<number> {
    const { db, spent } = counted(env.DB);
    const ctx = createExecutionContext();
    const request = new Request(ORIGIN + path, { headers: { cookie: owner.cookie }, redirect: "manual" });
    const answer = await app.fetch(request, { ...env, DB: db }, ctx);
    await answer.text();
    await waitOnExecutionContext(ctx);
    expect(answer.status).toBe(200);
    return spent.asked;
  }

  it("has a word for the conversations beside the words for all else, which is the one that changes with them", async () => {
    const paths = ["/p/Harbor/pulse", "/pulse"];
    for (const who of [owner, guest])
      for (const path of paths) {
        const before = await words(path, who);
        expect(before.marks).toMatch(/^\d+\.\d{4}-\d\d-\d\dT[\d:.]+Z$/);
        const screen = (await see(path === "/pulse" ? "/issues" : "/p/Harbor/issues", who)).html;
        expect(screen).toContain(`data-pulse="${before.pulse}" data-pulse-at="${path}"`);
        expect(screen).toContain(`data-marks="${before.marks}" data-marks-at="/issues/work"`);
        await new Promise((later) => setTimeout(later, 2)); // times have milliseconds
        await tell(
          keys["Sweep the deck"]!,
          { session: "codex:deck", state: path === "/pulse" ? "working" : "asking" },
          desk,
        );
        const after = await words(path, who);
        expect(after.pulse).toBe(before.pulse);
        expect(after.marks).not.toBe(before.marks);
        // The same told again changes nothing.
        await tell(
          keys["Sweep the deck"]!,
          { session: "codex:deck", state: path === "/pulse" ? "working" : "asking" },
          desk,
        );
        expect(await words(path, who)).toEqual(after);
      }
    // A change of an issue changes the other words, and not this one.
    const before = await words("/p/Harbor/pulse");
    await new Promise((later) => setTimeout(later, 2));
    await json("PATCH", `/api/v1/issues/${keys["Scrub the hull"]}`, { priority: "high" });
    const after = await words("/p/Harbor/pulse");
    expect(after.marks).toBe(before.marks);
    expect(after.pulse).not.toBe(before.pulse);
  });

  it("is given the marks alone then: of every issue that is worked on, as the lists draw them", async () => {
    const list = await centre("/p/Harbor/issues");
    const drawn = (key: string) => list.split(`data-mark="${key}">`)[1]!.split(/<\/span><span>|<\/span><\/small>/)[0]!;
    const { status, now, marks: all, whole } = await marks();
    expect(status).toBe(200);
    expect(now).toBe((await words("/pulse")).marks);
    expect(whole).toEqual({});
    expect(Object.keys(all).sort()).toEqual(["HAR-1", "HAR-2", "HAR-3", "HAR-4", "HAR-5", "HAR-6", "HAR-7", "HAR-9"]);
    for (const key of ["HAR-1", "HAR-3", "HAR-4", "HAR-5"]) expect(`${all[key]}</span>`).toContain(drawn(key));
    expect(wordsOf(` >${all["HAR-1"]}`)).toBe("laptop asks");
    expect(wordsOf(` >${all["HAR-4"]}`)).toBe("desk awaits your reply +2 more");
    expect(wordsOf(` >${(await marks("", owner, "ja")).marks["HAR-1"]}`)).toBe("laptop が質問中");
  });

  it("is given all that an issue says of them too, where the screen shows that", async () => {
    await decks({ [DECK]: agent });
    const { whole } = await marks("?all=HAR-1&all=HAR-8&all=HAR-7&all=NOT-1");
    expect(Object.keys(whole).sort()).toEqual(["HAR-1", "HAR-7", "HAR-8"]);
    expect(whole["HAR-1"]).toBe(await onIssue("Repair the crane"));
    expect(whole["HAR-8"]).toBe(await onIssue("Scrub the hull"));
    expect(wordsOf(` >${whole["HAR-8"]}`)).toBe("Start in Agent Deck");
    expect(wordsOf(` >${whole["HAR-7"]}`)).not.toContain("Start");
    await decks({ none: agent });
    expect((await marks("?all=HAR-8")).whole).toEqual({ "HAR-8": "" });
  });

  it("tells somebody invited no more by that than the screens do, and nobody who is not signed in anything", async () => {
    const theirs = await marks("?all=HAR-1", guest);
    expect(wordsOf(` >${theirs.marks["HAR-1"]}`)).toBe("Working on laptop");
    expect(wordsOf(` >${theirs.marks["HAR-2"]}`)).toBe("Working on laptop");
    expect(theirs.whole["HAR-1"]).toBe(await onIssue("Repair the crane", guest));
    const all = JSON.stringify(theirs);
    for (const kept of ["asks", "Asks", "awaits", "Awaits", "Mend the crane", "claude:crane", "claude%3A", DECK])
      expect(all, kept).not.toContain(kept);
    // A project that is closed to them: nothing of its issues.
    await json("POST", "/api/v1/issues/trackers", { project: "Vault", key: "VAU" });
    const secret = await issue("Vault", "Count the gold");
    await tell(secret, { session: "claude:gold", state: "working" });
    await env.DB.prepare("update spaces set access = 'members' where name = 'Vault'").run();
    expect((await marks(`?all=${secret}`)).marks[secret]).toContain("laptop");
    const closed = await marks(`?all=${secret}`, guest);
    expect(closed.marks[secret]).toBeUndefined();
    expect(closed.whole).toEqual({});
    expect((await marks("", stranger)).status).not.toBe(200);
  });

  it("asks the database no more often for the words than before, and once for the marks", async () => {
    // Once to know who asks, and once for all that is asked.
    expect(await asked("/p/Harbor/pulse")).toBe(2);
    expect(await asked("/pulse")).toBe(2);
    expect(await asked("/issues/work?all=HAR-1")).toBe(2);
  });
});
