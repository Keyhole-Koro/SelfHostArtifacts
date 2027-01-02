/** Where somebody looks at what was made, one issue after the other: what stands there, in which order, and where it leads. */
import { beforeAll, describe, expect, it } from "@codesk/testing";
import { ORIGIN, sessionCookie } from "./support/helpers.ts";
import {
  agent,
  begin,
  did,
  dock,
  guest,
  hiddenIn,
  issue,
  json,
  linkTo,
  owner,
  page,
  partOf,
  read,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

type Who = typeof owner;
const JA = { "accept-language": "ja" };
let robin: Who;

beforeAll(async () => {
  await begin();
  robin = await sessionCookie("viewer");
  await env.DB.batch([
    env.DB.prepare("update users set name = 'Robin' where id = ?").bind(robin.userId),
    env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id),
  ]);
});

/** A project of its own, with its first issue. */
async function project(name: string, key: string): Promise<void> {
  await json("POST", "/api/v1/issues/trackers", { project: name, key });
}
/** The way to what waits there, which goes on to the first of them. */
const first = async (name: string, who = owner): Promise<string> =>
  (await see((await see(`/p/${name}/review`, who)).to!, who)).html;
const handOver = (key: string, report: string) => json("PATCH", `/api/v1/issues/${key}`, { report });
const say = (key: string, body: string) => json("POST", `/api/v1/issues/${key}/comments`, { body });
const pull = (key: string, state = "open", n = 7) =>
  json("POST", "/api/v1/issues/pulls", {
    pulls: [{ url: `https://github.com/o/app/pull/${n}`, title: `${key}: the work`, branch: "work", state }],
  });
const name = (key: string, who: Who) => send(`/issues/${key}/receiver`, { receiver: who.userId });
/** The rows at the left, under their headings. */
const list = (html: string): string =>
  read(html, "left").replace(/^.*?(?=For you|For others|Received|$)| Recent pages.*$/g, "");
/** What stands at the lower edge. */
const decide = (html: string): string =>
  wordsOf(
    partOf(html, 'class="decide"')
      .split("</section>")[0]!
      .replace(/<details.*?<\/details>/s, "…"),
  );
const centre = (html: string): string => read(html, "centre");
const toast = (html: string): string => wordsOf(partOf(html, 'class="toast"').split("</div>")[0]!);
/** Presses what receives the issue that is open, and gives the screen after that. */
async function receive(html: string, key: string, who = owner) {
  const { to } = await send(`/issues/${key}/accept`, hiddenIn(html, `/issues/${key}/accept`), who);
  return { to, html: (await see(to, who)).html };
}

describe("the way there", () => {
  it("is among the places of a project while something is in review, with how much waits for the reader", async () => {
    await project("Harbor", "HAR");
    const places = async (who = owner, headers = {}) =>
      wordsOf(partOf((await see("/p/Harbor", who, headers)).html, 'class="places"').split("</nav>")[0]!);
    const key = await issue("Harbor", "Mend the crane");
    expect(await places()).toBe("Top Sprint Issues 1");
    await handOver(key, "It turns.");
    await issue("Harbor", "Mend the hook", { state: "in_review" });
    expect(await places()).toBe("Top Sprint Review 2 Issues 2");
    expect(await places(owner, JA)).toBe("トップ スプリント レビュー 2 課題 2");
    expect(await places(guest), "who receives none of them").toBe("Top Review Issues 2");
    await name(key, robin);
    expect(await places()).toBe("Top Sprint Review 1 Issues 2");
    expect(await places(robin)).toBe("Top Review 1 Issues 2");
  });

  it("is on the issue and beside a list for whoever receives it, and the others read who does", async () => {
    await project("Pier", "PIE");
    const key = await issue("Pier", "Mend the pier");
    await handOver(key, "It holds.");
    const both = async (who = owner, headers = {}) =>
      Promise.all(
        [`/issues/${key}`, `/p/Pier/issues?open=${key}`].map(async (path) => {
          const { html } = await see(path, who, headers);
          return partOf(html, path.includes("open") ? 'data-region="right"' : 'data-region="centre"');
        }),
      );
    for (const html of await both()) expect(linkTo(html, "Look at what was made")).toBe(`/p/Pier/review?issue=${key}`);
    for (const html of await both(guest)) {
      expect(html).not.toContain("/review?");
      expect(wordsOf(html)).toContain("The owner receives it.");
    }
    await name(key, robin);
    for (const html of await both(robin, JA)) expect(linkTo(html, "確かめる")).toBe(`/p/Pier/review?issue=${key}`);
    for (const html of await both(owner, JA)) expect(wordsOf(html)).toContain("Robinが受け取ります。");
    await receive((await see(`/p/Pier/review?issue=${key}`, robin)).html, key, robin);
    for (const html of await both(robin)) expect(wordsOf(html)).not.toMatch(/Look at what|receives it/);
  });
});

describe("one after the other", () => {
  it("they come with the most urgent first, then with the one that has waited longest", async () => {
    await project("Shoal", "SHO");
    const [old, low, urgent, theirs] = [
      await issue("Shoal", "Old", { state: "in_review" }),
      await issue("Shoal", "Low", { state: "in_review", priority: "low" }),
      await issue("Shoal", "Urgent", { state: "in_review", priority: "urgent" }),
      await issue("Shoal", "For Robin", { state: "in_review", priority: "urgent" }),
    ];
    await issue("Shoal", "Not in review", { state: "in_progress" });
    await name(theirs, robin);
    expect((await see("/p/Shoal/review")).to).toBe(`/p/Shoal/review?issue=${urgent}`);
    const html = await first("Shoal");
    expect(list(html)).toMatch(
      new RegExp(
        `^For you to receive 3 Urgent ${urgent} Urgent \\S+ Low ${low} \\S+ Old ${old} \\S+ For others to receive 1 For Robin ${theirs} Robin Urgent \\S+$`,
      ),
    );
    expect(centre(html)).toMatch(new RegExp(`^${urgent} Urgent in review since \\S+ 1 of 3 Urgent `));
    expect(dock(html)).toEqual(["Home 4", "Menu", "Review 3", "Previous", "Next"]);
    expect(linkTo(html, "Next")).toBe(`/p/Shoal/review?issue=${low}`);

    // Received, the next one is there, and the line that says so can take it back.
    const after = await receive(html, urgent);
    expect(after.to).toBe(`/p/Shoal/review?issue=${low}&${did(`accepted.${urgent}`)}`);
    expect(centre(after.html)).toContain("1 of 2 Low");
    expect(toast(after.html)).toBe(`${urgent} is received Undo`);
    const undo = partOf(after.html, 'class="toast"');
    const back = await send(`/issues/${urgent}/accept`, hiddenIn(undo, `/issues/${urgent}/accept`));
    expect(centre((await see(back.to)).html)).toContain("1 of 3 Urgent");
    // One that is received and taken back has waited as long as before.
    const oldest = await receive((await see(`/p/Shoal/review?issue=${old}`)).html, old);
    const undone = hiddenIn(partOf(oldest.html, 'class="toast"'), `/issues/${old}/accept`);
    const recent = await issue("Shoal", "New", { state: "in_review" });
    expect(list((await see((await send(`/issues/${old}/accept`, undone)).to)).html)).toMatch(/ Old \S+ \S+ New /);

    // Given back in the same way.
    const last = (await see(`/p/Shoal/review?issue=${old}`)).html;
    const form = hiddenIn(last, `/issues/${old}/return`);
    const { to } = await send(`/issues/${old}/return`, { ...form, body: "Once more." });
    expect(to).toBe(`/p/Shoal/review?issue=${recent}&${did(`returned.${old}`)}`);
    expect(toast((await see(to)).html)).toBe(`${old} is given back`);
  });

  it("until none is left, and one that is not merged yet stands for itself", async () => {
    await project("Creek", "CRE");
    const [one, two] = [await issue("Creek", "Dig"), await issue("Creek", "Fill")];
    for (const key of [one, two]) await handOver(key, "Done.");
    await pull(one, "open", 21);
    const before = await first("Creek");
    expect(decide(before)).toBe(
      "Once you receive it, its pull requests can be merged. The issue is done with that. … Receive",
    );
    const next = await receive(before, one);
    expect(toast(next.html)).toBe(`${one} is received Undo`);
    expect(list(next.html)).toMatch(/^For you to receive 1 Fill \S+ \S+ Received, to be merged 1 Dig \S+ \S+$/);
    expect(decide(next.html)).toBe("Once you receive it, the issue is done. … Receive");
    const none = await receive(next.html, two);
    expect(centre(none.html)).toBe("Review Nothing waits for you to receive it.");
    expect(dock(none.html)).toEqual(["Home 4", "Menu", "Review"]);

    const waits = (await see(`/p/Creek/review?issue=${one}`)).html;
    expect(decide(waits)).toMatch(/^Received \S+( now)? Take back It is done once its pull requests are merged\.$/);
    await send(`/issues/${one}/accept`, hiddenIn(waits, `/issues/${one}/accept`));
    expect(decide((await see(`/p/Creek/review?issue=${one}`)).html)).toContain("Receive");
  });
});

describe("what there is to look at", () => {
  it("is the report, the pull requests and pages, what was said since, and folded what was asked for", async () => {
    await project("Wharf", "WHA");
    const key = await issue("Wharf", "Mend the wharf", { body: "All planks." });
    const map = await page("Wharf", "Map of the wharf");
    await say(key, "I begin.");
    await pull(key, "open", 31);
    await json("PATCH", `/api/v1/issues/${key}`, {
      report: "**Two** are new.",
      links: [{ url: `${ORIGIN}/a/${map}` }],
    });
    await say(key, "A third one, too.");
    const { html } = await see(`/p/Wharf/review?issue=${key}`);
    expect(centre(html)).toMatch(
      /^WHA-1 in review since \S+ Mend the wharf Report Your agent \(laptop\) \S+ Two are new\. To look at WHA-1: the work #31 Open Changes Map of the wharf Said since then Your agent \(laptop\) \S+ A third one, too\. What was asked for All planks\. Everything about it /,
    );
    expect(html).toContain('<details class="fold" data-key="asked:WHA-1">');
    expect(read(html, "right"), "which has nothing of that once more").not.toMatch(/#31|Map of the wharf/);
    expect(centre((await see(`/p/Wharf/review?issue=${key}`, owner, JA)).html)).toMatch(
      /^WHA-1 \S+ からレビュー待ち Mend the wharf 報告 .* 見るもの .* そのあとのコメント .* 頼んだこと /,
    );
  });

  it("without a report is the last comment of an agent, and what was asked for is open", async () => {
    await project("Quay", "QUA");
    const key = await issue("Quay", "Mend the quay", { body: "All stones.", state: "in_review" });
    const shown = async () => (await see(`/p/Quay/review?issue=${key}`)).html;
    expect(centre(await shown())).toContain("Mend the quay The agent has not said what there is to look at. What was");
    await say(key, "The stones are in.");
    await say(key, "And dry.");
    await send(`/issues/${key}/comments`, { body: "Good to know." });
    const html = await shown();
    expect(centre(html)).toMatch(/Mend the quay The last comment of an agent Your agent \(laptop\) \S+ And dry\. What/);
    expect(html).toContain('data-key="asked:QUA-1" open>');
  });

  it("says that something was pushed after it was received, until it is received once more", async () => {
    await project("Slip", "SLI");
    const key = await issue("Slip", "Mend the slip");
    const push = (head: string) => {
      const about = { title: key, branch: "slip", state: "open", head: head.repeat(40) };
      return json("POST", "/api/v1/issues/pulls", { pulls: [{ url: "https://github.com/o/app/pull/41", ...about }] });
    };
    const shown = async () => (await see(`/p/Slip/review?issue=${key}`)).html;
    const PUSHED = "Something was pushed after you had received it.";
    await push("a");
    expect(centre(await shown())).not.toContain(PUSHED);
    await receive(await shown(), key);
    await push("b");
    expect(centre(await shown())).toContain(PUSHED);
    await receive(await shown(), key);
    expect(centre(await shown())).not.toContain(PUSHED);
  });

  it("has what an agent asks above all else", async () => {
    await project("Reef", "REE");
    const key = await issue("Reef", "Mark the reef");
    await handOver(key, "With two buoys.");
    await json("POST", `/api/v1/issues/${key}/comments`, { body: "Or three?", ask: true, choices: ["Two", "Three"] });
    expect(centre((await see(`/p/Reef/review?issue=${key}`)).html)).toMatch(/Mark the reef .*Or three\?.*Report/);
    expect(centre((await see(`/p/Reef/review?issue=${key}`, guest)).html)).not.toContain("Or three?");
  });
});

describe("what cannot be received there", () => {
  it("says who receives it, and the owner can do so instead", async () => {
    await project("Dune", "DUN");
    const key = await issue("Dune", "Plant grass", { state: "in_review" });
    const shown = async (who = owner) => (await see(`/p/Dune/review?issue=${key}`, who)).html;
    expect(decide(await shown(guest))).toBe("The owner receives it.");
    await name(key, robin);
    expect(decide(await shown(robin))).toContain("… Receive");
    const html = await shown();
    expect(decide(html)).toBe("Robin receives it. I receive it");
    await send(`/issues/${key}/receiver`, { ...hiddenIn(html.split('class="decide"')[1]!, `/issues/${key}/receiver`) });
    expect(decide(await shown())).toContain("… Receive");
  });

  it("is left to the browser with their passkey", async () => {
    const key = await issue("Dune", "Water the grass", { state: "in_review" });
    const looking = await sessionCookie({ userId: owner.userId });
    await env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf).run();
    const { html } = await see(`/p/Dune/review?issue=${key}`, looking);
    expect(html).not.toContain(`/issues/${key}/accept`);
    expect(html).toContain('class="decide"');
  });

  it("is an issue that is not in review: it says where that is, and goes on with the next one", async () => {
    await project("Cove", "COV");
    const [gone, next] = [await issue("Cove", "Sweep"), await issue("Cove", "Wipe", { state: "in_review" })];
    const { html } = await see(`/p/Cove/review?issue=${gone.toLowerCase()}`);
    expect(centre(html)).toBe(
      `Review ${gone} is not in review any more. Sweep ${gone} Not begun Go on with the next one`,
    );
    expect(linkTo(html, "Go on")).toBe(`/p/Cove/review?issue=${next}`);
    // Of another project's issue, and of one that never was, it says no more than that.
    for (const key of ["DUN-1", "COV-99", "x"])
      expect(centre((await see(`/p/Cove/review?issue=${key}`)).html)).toBe(
        `Review ${key.toUpperCase()} is not in review any more. Go on with the next one`,
      );
  });

  it("is anything of a project that one does not see", async () => {
    await project("Vault", "VAU");
    await issue("Vault", "Count the coins", { state: "in_review" });
    await env.DB.prepare(
      "insert or replace into spaces (name, access, created_at) values ('Vault', 'members', '2027')",
    ).run();
    expect((await see("/p/Vault/review", guest)).status).toBe(404);
    expect((await see("/p/Cove/review?issue=VAU-1", guest)).html).not.toContain("Count the coins");
  });
});
