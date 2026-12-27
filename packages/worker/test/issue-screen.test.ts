/** An issue on its own screen: who finds what there, what can be done, what the site says afterwards, and what undoes it. */
import { beforeAll, describe, expect, it } from "@rolltop/testing";
import { D1 } from "./support/d1.ts";
import { browserGet, ORIGIN, publish, sessionCookie, signedFetch } from "./support/helpers.ts";
import {
  agent,
  begin,
  blocks,
  did,
  dock,
  guest,
  hiddenIn,
  issue,
  json,
  linkTo,
  owner,
  partOf,
  read,
  see,
  send,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

type Who = typeof owner;
const JA = { "accept-language": "ja" };
/** Lets everybody read and comment, and may change the issues of Harbor itself. */
let editor: Who;
/** The owner in a browser that a link from their computer has signed in: it only looks. */
let looking: Who;

const whole = async (key: string): Promise<any> => (await signedFetch(agent, "GET", `/api/v1/issues/${key}`)).json();
const patch = (key: string, change: object) => json("PATCH", `/api/v1/issues/${key}`, change);
const say = async (key: string, body: string, more: object = {}): Promise<string> =>
  (await json("POST", `/api/v1/issues/${key}/comments`, { body, ...more })).id;

/** What stands in one part of the centre, or of the right pane. */
const block = (html: string, name: string, region = "centre"): string =>
  (html.split(`data-region="${region}"`)[1] ?? "").split(`data-block="${name}"`)[1]?.split("data-block=")[0] ?? "";
const toast = (html: string): string => partOf(html, 'class="toast"');
const menu = (html: string, name: string): string =>
  html.split(`aria-label="${name}: `)[1]?.split("</details>")[0] ?? "";
/** Sends a form of the screen as it is drawn: the first one that has all of these in it. */
async function press(html: string, ...marks: string[]) {
  const form = html.split("<form").find((one) => marks.every((mark) => one.split("</form>")[0]!.includes(mark)));
  const action = /action="([^"]+)"/.exec(form ?? "")?.[1];
  if (!action) throw new Error(`There is no form with ${marks.join(" and ")}.`);
  return send(action, hiddenIn(`<form${form}`, action));
}

beforeAll(async () => {
  await begin();
  [editor, looking] = [await sessionCookie("viewer"), await sessionCookie({ userId: owner.userId })];
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await env.DB.batch([
    env.DB.prepare("insert into space_members (space, user_id, role) values ('Harbor', ?, 'editor')").bind(
      editor.userId,
    ),
    env.DB.prepare("update sessions set session_kind = 'device' where csrf = ?").bind(looking.csrf),
    env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, agent.id),
  ]);
});

describe("the screen of an issue", () => {
  let key: string;
  let above: string;
  let before: string;
  beforeAll(async () => {
    above = await issue("Harbor", "A new map of the harbour");
    before = await issue("Harbor", "Read the list of lights", { state: "done" });
    await json("POST", "/api/v1/issues/milestones", { project: "Harbor", name: "Summer" });
    await publish(agent, { "index.html": "x" }, { title: "Plan of the year", project: "Harbor" });
    key = await issue("Harbor", "Draw the tides on the map", {
      body: "So that nobody has to look it up.\n\n- [x] Read the tables\n- [ ] Choose the colours",
      priority: "high",
      labels: ["Map", "Tides"],
      milestone: "Summer",
      branch: "har-tides",
      parent: above,
      blocked_by: [before],
      links: [{ url: "https://example.com/tides", title: "Where the tables are" }],
      decision: "Which colour at night?",
      choices: ["Light blue", "Green"],
    });
    await issue("Harbor", "Take over the tables", { parent: key, state: "done" });
    await issue("Harbor", "Add it to the legend", { parent: key });
  });

  it("has the issue in the centre and what is known of it beside that", async () => {
    const { html } = await see(`/issues/${key}`);
    expect(html).toContain(`<title>${key} Draw the tides on the map`);
    expect(wordsOf(partOf(html, 'class="trail"'))).toMatch(new RegExp(`^Issues ${key} `));
    expect(wordsOf(block(html, "issue"))).toMatch(
      /^Not begun .* High priority Your agent \(laptop\) opened it .* Draw the tides on the map Waits for your decision Which colour at night\? 1 Light blue 2 Green Write another answer .* So that nobody has to look it up. Read the tables Choose the colours$/,
    );
    expect(wordsOf(block(html, "parts"))).toBe(
      `Parts 1 / 2 Take over the tables ${key.replace(/\d+/, (n) => String(Number(n) + 1))} Add it to the legend ${key.replace(/\d+/, (n) => String(Number(n) + 2))} Add a part`.replace(
        "1 / 2",
        "1/2",
      ),
    );
    const facts = wordsOf(block(html, "facts", "right"));
    for (const fact of ["Priority High", "Milestone Summer", "Labels Map, Tides", "Branch har-tides Copy", "Updated"])
      expect(facts).toContain(fact);
    expect(wordsOf(block(html, "together", "right"))).toMatch(
      new RegExp(
        `^Part of A new map of the harbour ${above} Blocked by Read the list of lights ${before} Links Where the tables are example.com Link an issue`,
      ),
    );
    expect(blocks(html, "right")).toEqual(["facts", "together"]);
    // The bar of a phone: what leads on stands where it does in the project and on a page, for the thumb.
    expect(dock(html)).toEqual(["Home 1", "Menu", "Issues", "Comment", "Edit"]);
  });

  it("speaks the reader's language", async () => {
    const { html } = await see(`/issues/${key}`, owner, JA);
    expect(html).toContain('<html lang="ja"');
    for (const word of ["判断待ち", "優先度高", "エージェント（laptop）が作成", "ほかの答えを書く"])
      expect(wordsOf(block(html, "issue"))).toContain(word);
    for (const word of ["優先度 高", "マイルストーン Summer", "ラベル Map, Tides", "ブランチ har-tides コピー"])
      expect(wordsOf(block(html, "facts", "right"))).toContain(word);
    for (const word of ["上位の課題", "先にする課題", "リンク", "課題をつなぐ", "判断待ちにする"])
      expect(read(html, "right").includes(word), word).toBe(word !== "判断待ちにする"); // It waits already.
  });

  it("draws the right pane twice, so that a narrow window has it in the centre, and names nothing twice", async () => {
    for (const path of [`/issues/${key}`, `/issues/${key}?edit=1`, "/issues/new?project=Harbor"]) {
      const { html } = await see(path);
      const ids = [...html.matchAll(/<[^>]+ id="([^"]+)"/g)].map(([, id]) => id!);
      expect(
        ids.filter((id, i) => ids.indexOf(id) !== i),
        path,
      ).toEqual([]);
      for (const [, list] of html.matchAll(/ list="([^"]+)"/g)) expect(ids, path).toContain(list);
      for (const [, label] of html.matchAll(/<label for="([^"]+)"/g)) expect(ids, path).toContain(label);
    }
    const { html } = await see(`/issues/${key}`);
    const centre = html.split('data-region="centre"')[1]!.split("</main>")[0]!;
    expect(wordsOf(centre.split('class="below"')[1]!.split('data-block="talk"')[0]!)).toContain("Milestone Summer");
  });

  it("gives whoever may only read nothing to press but the field for a comment, and tells them nothing of what waits", async () => {
    const { html } = await see(`/issues/${key}`, guest);
    const forms = [...html.matchAll(/<form[^>]* action="([^"]*)"/g)].map(([, action]) => action);
    expect(new Set(forms)).toEqual(new Set([`/issues/${key}/comments`]));
    expect(html).not.toMatch(/data-ticks|data-menu|\?edit=|name="decides"|Waits for|on the owner|issue-options/);
    expect(wordsOf(block(html, "issue"))).toMatch(/^Not begun .*Viewer’s agent|^Not begun/);
    expect(html).toContain('<input type="checkbox" disabled');
    // They read the question like any other comment, with what was offered.
    expect(wordsOf(block(html, "talk"))).toMatch(/Question .* Which colour at night\? Light blue Green Reply/);
    expect(linkTo(html, "Summer")).toBe("/p/Harbor/issues?issues.milestone=Summer");
    expect(linkTo(html, "Tides")).toBe("/p/Harbor/issues?issues.label=Tides");
    expect(html).toContain("You can comment. Only who can edit the project changes its issues.");
  });

  it("gives an editor all but what only the owner does", async () => {
    const { html } = await see(`/issues/${key}`, editor);
    expect(html).toContain("data-ticks");
    expect(linkTo(html, "Edit")).toBe(`/issues/${key}?edit=1`);
    expect(html).not.toMatch(/name="decides"|Waits for|Delete the issue|Put on my list|on the owner/);
    expect((await send(`/issues/${key}`, { waiting: "1" }, editor)).status).toBe(403);
  });

  it("has nothing to write in a browser that only looks, but the way to sign in", async () => {
    const { html } = await see(`/issues/${key}`, looking);
    expect(html).not.toMatch(/<form(?![^>]*action="\/(?:search|issues|pages)")|data-menu|\?edit=/);
    expect(linkTo(html, "Sign in to write")).toBe(`/auth/login?next=${encodeURIComponent(`/issues/${key}`)}`);
    // What waits for them they do see.
    expect(wordsOf(block(html, "issue"))).toContain("Waits for your decision Which colour at night?");
    expect(wordsOf(block((await see(`/issues/${key}?edit=1`, looking)).html, "issue"))).toContain("Draw the tides");
  });

  // Who asks, which issue it is, then three at the same time (it, all around it, what hangs on it), and what these name.
  it("asks the database at most six times", async (t) => {
    const calls = t.mock.method(D1.prototype, "batch");
    await see(`/issues/${key}`);
    const reads = calls.mock.calls.filter(({ arguments: [all] }) =>
      all.some(({ sql }) => /^\s*(select|with)/i.test(sql)),
    );
    expect(reads.length).toBeLessThanOrEqual(6);
  });

  it("says in one line what could stand there, where nothing does", async () => {
    const bare = await issue("Harbor", "Paint the door");
    const { html } = await see(`/issues/${bare}`);
    expect(wordsOf(block(html, "issue"))).toMatch(/Paint the door Write a description Add a part$/);
    expect(linkTo(html, "Write a description")).toBe(`/issues/${bare}?edit=1`);
    expect(linkTo(html, "Add a part")).toBe(`/issues/new?project=Harbor&parent=${bare}`);
    expect(html).not.toContain("Comments and history");
    const theirs = (await see(`/issues/${bare}`, guest)).html;
    expect(wordsOf(block(theirs, "issue"))).toMatch(/Paint the door$/);
    expect(wordsOf(block(theirs, "facts", "right"))).toMatch(/^Updated /);
    expect(blocks(theirs, "right")).toEqual(["facts"]);
    // A closed one gets no new parts.
    await patch(bare, { state: "done" });
    expect((await see(`/issues/${bare}`)).html).not.toContain("Add a part");
  });
});

describe("what was done to an issue", () => {
  /** Follows a form to where it leads, and gives the line at the lower edge there. */
  const line = async (sent: { location: string }) =>
    toast(await (await browserGet(sent.location, owner.cookie)).text());

  it("is said with the way to undo it: another state", async () => {
    const key = await issue("Harbor", "Move me", { state: "in_progress" });
    const state = menu((await see(`/issues/${key}`)).html, "State");
    expect(wordsOf(`>${state}`)).toContain("Not begun");
    const moved = await send(`/issues/${key}`, { ...hiddenIn(`action="/x"${state}</form>`, "/x"), state: "done" });
    expect(moved.to).toBe(`/issues/${key}?${did(`moved.${key}.in_progress.done`)}`);
    const said = await line(moved);
    expect(wordsOf(said)).toContain(`${key} is now in “Done” Undo`);
    expect(wordsOf(toast((await see(moved.to, owner, JA)).html))).toContain(`${key}を完了にしました 元に戻す`);
    expect(wordsOf(await line(await press(said, 'name="state"')))).toContain("Undone");
    expect((await whole(key)).state).toBe("in_progress");
    // Only whoever did it is told, and nobody who has only been given the address.
    expect(toast((await see(moved.to, editor)).html)).toBe("");
  });

  it("is said with the way to undo it: one issue less", async () => {
    const [key, other] = [await issue("Harbor", "Tie me"), await issue("Harbor", "Tie me too")];
    const fields = { blocked_by: "blocked_by", blocks: "blocks", related: "related", duplicate_of: "duplicate_of" };
    for (const kind of [...Object.keys(fields), "parent"]) {
      await send(`/issues/${key}`, { link_kind: kind, other });
      const linked = async () => {
        const is = await whole(key);
        const others = [is.blocked_by_list, is.blocks, is.related, is.duplicate_of, [is.parent_issue]];
        return others.map((those: any[]) => those.some((one) => one?.key === other));
      };
      const was = await linked();
      expect(was.filter(Boolean).length, kind).toBe(1);
      const { html } = await see(`/issues/${key}`);
      const off = await press(html, `aria-label="Take off: ${other}"`);
      expect(await linked(), kind).toEqual([false, false, false, false, false]);
      const said = await line(off);
      expect(wordsOf(said), kind).toContain(`${other} is not linked any more Undo`);
      await press(said, `value="${kind}"`);
      expect(await linked(), kind).toEqual(was);
      await press((await see(`/issues/${key}`)).html, `aria-label="Take off: ${other}"`);
    }
    // That another one is a duplicate of it is kept at the other one.
    await send(`/issues/${other}`, { link_kind: "duplicate_of", other: key });
    const { html } = await see(`/issues/${key}`);
    expect(wordsOf(block(html, "together", "right"))).toContain(`Duplicates Tie me too ${other}`);
    const said = await line(await press(html, `aria-label="Take off: ${other}"`));
    expect(wordsOf(said)).toContain(`${other} is not linked any more`);
    expect(said).not.toContain("<form");
  });

  it("is said with the way to undo it: one link less, which comes back by its name", async () => {
    const url = "https://example.com/spec?a=1&b=2";
    const key = await issue("Harbor", "Link me", { links: [{ url, title: "What it has to do" }] });
    const off = await press((await see(`/issues/${key}`)).html, "remove_link");
    expect((await whole(key)).links).toEqual([]);
    const said = await line(off);
    expect(wordsOf(said)).toContain("The link is taken off Undo");
    expect(wordsOf(await line(await press(said, 'name="link"')))).toContain("Undone");
    expect((await whole(key)).links).toMatchObject([{ url, title: "What it has to do" }]);
  });

  it("is said with the way to undo it: an answer, after which the question waits again", async () => {
    const key = await issue("Harbor", "Ask me", { decision: "Rope or chain?", choices: ["Rope", "Chain"] });
    const { html } = await see(`/issues/${key}`);
    const hidden = hiddenIn(html, `/issues/${key}/comments`);
    const answered = await send(`/issues/${key}/comments`, { ...hidden, choice: "Chain" });
    expect(answered.to).toMatch(new RegExp(`^/issues/${key}\\?${did(`answered.${key}`)}\\.\\w+$`));
    const after = (await see(answered.to)).html;
    expect(wordsOf(toast(after))).toContain(`${key} is answered: “Chain” Undo`);
    expect(wordsOf(block(after, "talk"))).toMatch(
      /Question .* Rope or chain\? Rope Chain \( ?Taken ?\) You Decided .* Chain/,
    );
    await press(toast(after), "<button>");
    expect(await whole(key)).toMatchObject({
      decision_since: expect.any(String),
      questions: [{ id: hidden.reply_to }],
    });
  });

  it("is said, and that is all, where nobody has to decide any more", async () => {
    const key = await issue("Harbor", "Ask nobody", { decision: "Now or later?" });
    const hidden = hiddenIn((await see(`/issues/${key}`)).html, `/issues/${key}/comments`);
    const settled = await send(`/issues/${key}/comments`, { ...hidden, settle: "1" });
    expect(settled.to).toBe(`/issues/${key}?${did(`settled.${key}`)}`);
    expect(wordsOf(await line(settled))).toContain(`${key} is off your list`);
    expect(await line(settled)).not.toContain("<form");
  });

  it("is said in the list that it was in when it is deleted, and brings it back there", async () => {
    const key = await issue("Harbor", "Forget me");
    const gone = await press((await see(`/issues/${key}`)).html, "Delete the issue");
    const there = await see(gone.to);
    expect(there.html).not.toContain(">Forget me<");
    expect(wordsOf(toast(there.html))).toContain(`${key} is deleted Undo`);
    const back = await press(toast(there.html), "/restore");
    expect(back.to).toBe(`/p/Harbor/issues?${did("undone")}`);
    expect((await see(back.to)).html).toContain(">Forget me<");
  });

  it("leads back to the text that one is writing when a value beside it is changed", async () => {
    const key = await issue("Harbor", "Two things at once");
    const { html } = await see(`/issues/${key}?edit=1&${did("undone")}`);
    const priority = menu(html, "Priority");
    const changed = await send(`/issues/${key}`, { ...hiddenIn(`action="/x"${priority}</form>`, "/x"), priority: "2" });
    expect(changed.to).toBe(`/issues/${key}?edit=1`);
  });
});

describe("the title and the description", () => {
  it("become fields in their places, with what one began from", async () => {
    const key = await issue("Harbor", "Mend <the> net", { body: "One.\n\nTwo." });
    const { html } = await see(`/issues/${key}?edit=1`);
    const fields = block(html, "edit");
    expect(fields).toContain('<input type="hidden" name="title_was" value="Mend &lt;the&gt; net">');
    expect(fields).toContain('<textarea name="base" hidden>\nOne.\n\nTwo.</textarea>');
    expect(fields).toMatch(/<textarea class="title" name="title"[^>]*>\nMend &lt;the&gt; net<\/textarea>/);
    expect(fields).toMatch(/<textarea name="body"[^>]* autofocus[^>]*>\nOne.\n\nTwo.<\/textarea>/);
    expect(linkTo(html, "Cancel")).toBe(`/issues/${key}`);
    expect(blocks(html, "centre")).toEqual(["edit"]);
    expect(blocks(html, "right")).toEqual(["facts", "together"]);
    // Whoever may not change it reads it at that address too.
    expect((await see(`/issues/${key}?edit=1`, guest)).html).not.toContain('name="base"');
  });

  it("take a title of several lines as one", async () => {
    const key = await issue("Harbor", "Short");
    await send(`/issues/${key}`, { title: "A title\r\nthat was  broken ", title_was: "Short" });
    expect((await whole(key)).title).toBe("A title that was broken");
    expect((await send(`/issues/${key}`, { title: " \n ", title_was: "Short" })).status).toBe(400);
  });

  it("tell a script by a word of its own that somebody else was there first, and people in their language", async () => {
    const key = await issue("Harbor", "Both", { body: "one" });
    await patch(key, { body: "one by the agent" });
    const change = { title: "Both", title_was: "Both", body: "one by me", base: "one" };
    const soft = { "x-soft": "1", "sec-fetch-dest": "empty", accept: "*/*", ...JA };
    const no = await send(`/issues/${key}`, change, owner, soft);
    expect([no.status, no.text]).toEqual([409, "書いているあいだに同じところが変わったので、まだ保存していません。"]);
    expect((await whole(key)).body).toBe("one by the agent");
  });

  it("can be read as they were, and put back", async () => {
    const key = await issue("Harbor", "Look back", { body: "one\ntwo\n\nthree" });
    await patch(key, { body: "one\n2\n\nthree" });
    const { html } = await see(`/issues/${key}`);
    const was = linkTo(html, "What it said before")!;
    const then = (await see(was)).html;
    expect(then).toContain('<div class="diff"><p>one\n</p><del>two</del><ins>2</ins><p>\nthree\n</p></div>');
    expect(wordsOf(partOf(then, 'class="trail"'))).toMatch(new RegExp(`^Issues ${key} What it said before\\b`));
    // Who may only read reads that too, and has no button.
    expect((await see(was, guest)).html).not.toContain("Put this back");
    const back = await send(`/issues/${key}`, {
      body: "one\r\ntwo\r\n\r\nthree",
      base: "one\r\n2\r\n\r\nthree",
    });
    expect(back.to).toBe(`/issues/${key}`);
    expect((await whole(key)).body).toBe("one\ntwo\n\nthree");
    expect((await see(was)).html).not.toContain("Put this back");
    expect((await see(`/issues/${key}/was/none`)).status).toBe(404);
  });
});

describe("the talk", () => {
  it("has the answers under what they answer, and events between the comments", async () => {
    const key = await issue("Harbor", "Talk about it");
    const id = await say(key, "The first word");
    await patch(key, { state: "in_progress" });
    await say(key, "The last word");
    await say(key, "To the first", { reply_to: id });
    const talk = wordsOf(block((await see(`/issues/${key}`)).html, "talk"));
    const at = ["The first word", "To the first", "moved it to In progress", "The last word"].map((words) =>
      talk.indexOf(words),
    );
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBeGreaterThan(0);
  });

  it("tells in one line what one did at a time, and folds what is much", async () => {
    const key = await issue("Harbor", "Much happens");
    await patch(key, { state: "in_progress", priority: "urgent", add_labels: ["Boat"] });
    const events = (html: string) =>
      [...block(html, "talk").matchAll(/<p class="event"[^>]*><span>([\s\S]*?)<\/span> <time/g)].map(([, one]) =>
        wordsOf(`>${one}`),
      );
    const once = await see(`/issues/${key}`);
    expect(events(once.html)).toHaveLength(1);
    expect(events(once.html)[0]).toBe(
      "Your agent (laptop) set its priority to urgent, moved it to In progress, labeled it “Boat”",
    );
    const ja = events((await see(`/issues/${key}`, owner, JA)).html)[0];
    expect(ja).toBe("エージェント（laptop）が優先度を「緊急」に変更、「進行中」に変更、ラベル「Boat」を追加");
    for (let n = 0; n < 6; n++) await patch(key, { priority: n % 2 ? "low" : "high" });
    const { html } = await see(`/issues/${key}`);
    const [folded, rest] = block(html, "talk").split("</details>");
    expect(wordsOf(`>${folded}`)).toContain("5 more changes");
    expect(rest!.match(/class="event"/g)).toHaveLength(2);
  });

  it("lets everybody change what they wrote themselves, and answer", async () => {
    const key = await issue("Harbor", "Say it better");
    const sent = await send(`/issues/${key}/comments`, { body: "A word of mine" }, guest);
    const id = sent.to.split("#c-")[1]!;
    const mine = (await see(`/issues/${key}`, guest)).html;
    expect(wordsOf(partOf(mine, `id="c-${id}"`))).toMatch(/^You .* A word of mine Reply/);
    expect(linkTo(mine, "Edit")).toBe(`/issues/${key}?edit=${id}`);
    const field = (await see(`/issues/${key}?edit=${id}`, guest)).html;
    expect(field).toMatch(/<textarea name="body"[^>]*autofocus[^>]*>\nA word of mine<\/textarea>/);
    // The owner may delete it, but writes nothing in the name of another person.
    const theirs = (await see(`/issues/${key}?edit=${id}`)).html;
    expect(theirs).not.toContain("autofocus");
    expect(linkTo(theirs, "Edit")).toBe(`/issues/${key}?edit=1`);
    expect(theirs).toContain(`action="/issues/${key}/comments/${id}/delete"`);
    await send(`/issues/${key}/comments/${id}`, { body: "A better word" }, guest);
    expect(wordsOf(partOf((await see(`/issues/${key}`)).html, `id="c-${id}"`))).toMatch(
      /^Viewer .* edited .*A better word/,
    );
  });
});

describe("a new issue", () => {
  const fields = (html: string) => block(html, "new");
  const chosen = (html: string, name: string) =>
    /<option value="([^"]*)" selected>/.exec(
      fields(html).split(`<select name="${name}"`)[1]?.split("</select>")[0] ?? "",
    )?.[1];

  it("begins with what its address says, and leads to itself", async () => {
    const above = await issue("Harbor", "The whole", { labels: ["Boat"] });
    const { html } = await see("/issues/new?project=Harbor&state=backlog&milestone=Summer&label=Fresh");
    expect([chosen(html, "state"), chosen(html, "milestone")]).toEqual(["backlog", "Summer"]);
    expect(fields(html)).toMatch(/name="labels" value="Fresh" checked/);
    expect(fields(html)).toMatch(/name="labels" value="Boat"(?! checked)/);
    expect(fields(html)).toMatch(/<textarea class="title"[^>]* autofocus/);
    const part = (await see(`/issues/new?parent=${above}`)).html;
    expect(wordsOf(partOf(part, 'class="trail"'))).toMatch(new RegExp(`^Issues ${above} New part\\b`));
    expect(hiddenIn(part, "/issues/new")).toMatchObject({ project: "Harbor", parent: above });
    const made = await send("/issues/new", { ...hiddenIn(part, "/issues/new"), title: "A half", body: "" });
    expect(made.to).toMatch(/^\/issues\/HAR-\d+$/);
    expect(await whole(made.to.split("/")[2]!)).toMatchObject({ title: "A half", state: "todo", parent: above });
    // Not where there is no such thing.
    const odd = (await see("/issues/new?project=Harbor&state=asleep&milestone=Never&parent=HAR-9999")).html;
    expect([chosen(odd, "state"), chosen(odd, "milestone")]).toEqual(["todo", undefined]);
    expect(hiddenIn(odd, "/issues/new")).not.toHaveProperty("parent");
  });

  it("asks for the project where there are several, and only for those that one may add to", async () => {
    expect((await see("/issues/new?label=Fresh")).to).toBe("/issues/new?label=Fresh&project=Harbor");
    await json("POST", "/api/v1/issues/trackers", { project: "Atlas", key: "ATL" });
    const { html, status } = await see("/issues/new?label=Fresh");
    expect(status).toBe(200);
    expect(read(html, "centre")).toMatch(/^In which project\? At Atlas Ha Harbor$/);
    expect(linkTo(partOf(html, 'data-region="centre"'), "Ha Harbor")).toBe("/issues/new?label=Fresh&project=Harbor");
    // An editor of one of them is not asked.
    expect((await see("/issues/new", editor)).to).toBe("/issues/new?project=Harbor");
    expect((await see("/issues/new?project=Atlas", editor)).to).toBe("/issues/new?project=Harbor");
    expect((await see("/issues/new", guest)).status).toBe(403);
    const no = await send("/issues/new", { project: "Atlas", title: "Not for me" }, editor);
    expect(no.status).toBe(403);
  });

  it("has a picture that was sent before", async () => {
    // The picture is there before the issue is: the text that comes with it names it.
    const png = Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
      (c) => c.charCodeAt(0),
    );
    const { SELF } = await import("./support/runtime.ts");
    const res = await SELF.fetch(`${ORIGIN}/issues/files?project=Harbor&name=boat.png`, {
      method: "POST",
      headers: { cookie: owner.cookie, origin: ORIGIN, "x-csrf": owner.csrf },
      body: png,
    });
    const { path } = (await res.json()) as { path: string };
    const made = await send("/issues/new", { project: "Harbor", title: "As drawn", body: `![boat](${path})` });
    expect((await see(made.to)).html).toContain(`<a class="picture" href="${path}"`);
  });
});
