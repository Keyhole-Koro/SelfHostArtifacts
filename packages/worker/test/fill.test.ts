import { describe, expect, it } from "@rolltop/testing";
import { PAGE_SCRIPT_WORDS } from "../src/pages/script/words.ts";
import { fieldsIn, filledInto, haveSameFields, withMarks, withValues } from "../src/render/doc/fields.ts";
import { browserGet, browserPost, createDevice, ORIGIN, publish, sessionCookie } from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

const valuesIn = (md: string) => fieldsIn(md).map(({ value }) => value);
const written = (md: string, values: [number, string | boolean][]) => withValues(md, fieldsIn(md), new Map(values));

describe("fill-in fields in Markdown pages", () => {
  it("finds fields in text, lists and table cells, and task boxes in lists, in the order of the text", () => {
    const md = [
      "# Form",
      "",
      "Name: {{field}} and city: {{field: 大阪市}}",
      "",
      "| 項目 | 記入欄 |",
      "| --- | --- |",
      "| 代表者 | {{field: 山田 太郎}} |",
      "| 住所 | {{ field }} |",
      "",
      "- [ ] open",
      "* [x] done {{field: 2026-12-10}}",
      "1. [X] numbered",
      "  - [ ] nested",
      "> - [ ] quoted",
      "- [] not a box, [ ] not at the start",
    ].join("\n");
    expect(valuesIn(md)).toEqual(["", "大阪市", "山田 太郎", "", false, true, "2026-12-10", true, false, false]);
    for (const { line, start, end, value } of fieldsIn(md)) {
      expect(md.slice(start, end)).toMatch(typeof value === "string" ? /^\{\{.*\}\}$/ : /^\[[ xX]\]$/);
      expect(md.split("\n")[line]).toContain(md.slice(start, end));
    }
  });

  it("leaves code alone: fenced blocks and code spans", () => {
    const md = [
      "Show `{{field}}` like this:",
      "",
      "```",
      "{{field}}",
      "- [ ] in code",
      "```",
      "",
      "~~~~md",
      "{{field: x}}",
      "~~~~",
      "",
      "Real: {{field}}",
    ].join("\n");
    expect(fieldsIn(md).map(({ start }) => start)).toEqual([md.lastIndexOf("{{field}}")]);
  });

  it("reads escaped values, and fields the rich editor saved with escaped braces", () => {
    expect(valuesIn(String.raw`{{field: a\|b\}c\\d}}`)).toEqual(["a|b}c\\d"]);
    expect(valuesIn(String.raw`\{\{field: 1 \* 2 \_ 3\}\} and \{\{field\}\}`)).toEqual(["1 * 2 _ 3", ""]);
    // A brace the writer did not escape ends the field where it can: not taken as a field at all.
    expect(valuesIn("{{field: x}y}}")).toEqual([]);
  });

  it("writes only the changed places back, escaped, and reads them back the same", () => {
    const md = "| a | {{field:  keep  me }} |\n| b | {{field}} |\n\n- [ ] one\n- [x] two\n\nText {{field: old}} end\n";
    const out = written(md, [
      [1, "a|b } c\\d\nnext line"],
      [2, true],
      [3, false],
      [4, "  "],
    ]);
    expect(out).toBe(String.raw`| a | {{field:  keep  me }} |
| b | {{field: a\|b \} c\\d next line}} |

- [x] one
- [ ] two

Text {{field}} end
`);
    expect(valuesIn(out)).toEqual(["keep  me", "a|b } c\\d next line", true, false, ""]);
    // Nothing changed: the text stays as it was, to the byte.
    expect(written(md, [])).toBe(md);
  });

  it("round-trips values with every character the syntax uses", () => {
    for (const v of [
      "{{field}}",
      "}}",
      "\\",
      "\\}",
      "|",
      "a\\|b",
      "{",
      "x}",
      "末尾\\",
      "  spaced  out  ",
      "run `npm test` first",
      "`",
      "``` a",
      "\\`",
    ]) {
      // Twice on a line: two values with a backtick each are no code span.
      const out = written("| {{field}} | {{field}} |\nafter", [
        [0, v],
        [1, v],
      ]);
      expect(valuesIn(out), JSON.stringify(v)).toEqual([v.trim(), v.trim()]);
      expect(out.endsWith("|\nafter"), JSON.stringify(v)).toBe(true);
    }
    // One that was written with its backticks as they are, by hand or before they were escaped, is read whole too.
    expect(valuesIn("{{field: run `npm test` first}}")).toEqual(["run `npm test` first"]);
    // An escaped backtick begins no code span, and a backslash in one escapes nothing.
    expect(valuesIn("\\`{{field: a}}\\` and `\\`{{field: b}}`")).toEqual(["a", "b"]);
  });

  it("knows each field by its line and the heading before it, whatever is filled in", () => {
    const list = "## Shopping\n\n- [ ] milk {{field}}\n- [x] eggs\n\n## Trip\n\n- [ ] milk {{field: 2}}\n";
    const same = (from: string, to: string) => haveSameFields(list, list.replace(from, to));
    expect(same("[ ] milk {{field}}\n- [x] eggs", "[x] milk {{field: 6 | 7}}\n- [ ] eggs")).toBe(true);
    expect(same("## Trip\n", "## Trip\n\nSome words.\n")).toBe(true);
    expect(same("eggs", "tea")).toBe(false);
    expect(same("## Trip", "## Party")).toBe(false);
    expect(same("- [x] eggs\n", "")).toBe(false);
    expect(same("- [ ] milk {{field}}\n- [x] eggs", "- [x] eggs\n- [ ] milk {{field}}")).toBe(false);
  });

  it("puts into a newer text what was filled in into an older one, field by field", () => {
    const was = "# List\n\n| Bread | {{field}} |\n| Salt | {{field: a \\| b}} |\n\n- [ ] Rope\n- [x] Lamp\n";
    const fill = (md: string, values: [number, string | boolean][]) => withValues(md, fieldsIn(md), new Map(values));
    const now = `${fill(was, [[0, "Rin"]])}\nBring it on Friday.\n`;
    // Fields of neighbouring lines, and the same value from both.
    expect(
      filledInto(
        was,
        fill(was, [
          [1, "sea"],
          [2, true],
        ]),
        now,
      ),
    ).toEqual({
      text: fill(now, [
        [1, "sea"],
        [2, true],
      ]),
      clashes: [],
    });
    expect(filledInto(was, fill(was, [[0, "Rin"]]), now)).toEqual({ text: now, clashes: [] });
    // The same field with another value from each: what was written stands in the text, and the field is named.
    expect(
      filledInto(
        was,
        fill(was, [
          [0, "Mika"],
          [3, false],
        ]),
        now,
      ),
    ).toEqual({
      text: fill(now, [
        [0, "Mika"],
        [3, false],
      ]),
      clashes: [0],
    });
    // A box that both have ticked is ticked, and one cannot tick it two ways.
    expect(filledInto(was, fill(was, [[2, true]]), fill(was, [[2, true]]))?.clashes).toEqual([]);
    // More than values, or other fields by now: that is for the merge of lines.
    expect(filledInto(was, `${fill(was, [[0, "Mika"]])}\nA line more.\n`, now)).toBeUndefined();
    expect(filledInto(was, fill(was, [[0, "Mika"]]), `- [ ] Tent\n${now}`)).toBeUndefined();
    expect(filledInto(was, fill(was, [[0, "Mika"]]), now.replace("| Salt |", "| Sugar |"))).toBeUndefined();
  });

  it("marks each field with its number for the renderer, a box behind it", () => {
    const md = "- [ ] box {{field: v}}\n";
    expect(withMarks(md, fieldsIn(md), "77")).toBe("- [ ] \ue000770\ue001box \ue000771\ue001\n");
  });

  it("takes a task without words for a box too, as the editor leaves it, and marks it so that it is drawn as one", () => {
    const md = "- [ ]\n1. [x]\r\n- [ ]x\n> - [ ]";
    expect(valuesIn(md)).toEqual([false, true, false]);
    // The renderer draws a box only where something stands behind it: a blank and the mark do.
    expect(withMarks(md, fieldsIn(md), "7")).toBe(
      "- [ ] \ue00070\ue001\n1. [x] \ue00071\ue001\r\n- [ ]x\n> - [ ] \ue00072\ue001",
    );
    expect(withValues(md, fieldsIn(md), new Map([[0, true]]))).toBe("- [x]\n1. [x]\r\n- [ ]x\n> - [ ]");
  });

  it("offers filling in on the latest version of a Markdown page, to the people who may edit it", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const editor = await sessionCookie("viewer");
    const reader = await sessionCookie("viewer");
    await browserPost("/projects/Fill/members", owner.cookie, {
      csrf: owner.csrf,
      user: editor.userId,
      role: "editor",
    });
    await browserPost("/projects/Fill/members", owner.cookie, {
      csrf: owner.csrf,
      user: reader.userId,
      role: "viewer",
    });
    const md = await publish(
      device,
      { "index.md": "# Form\n\n{{field}}\n" },
      { project: "Fill", title: "Form", entry: "index.md" },
    );
    const html = await publish(device, { "index.html": "<p>x</p>" }, { project: "Fill" });
    const canFill = async (path: string, cookie: string) =>
      /<div class="stage"[^>]* data-fill[ >]/.test(await (await browserGet(path, cookie)).text());
    expect(await canFill(`/a/${md.body.id}`, owner.cookie)).toBe(true);
    expect(await canFill(`/a/${md.body.id}`, editor.cookie)).toBe(true);
    expect(await canFill(`/a/${md.body.id}`, reader.cookie)).toBe(false);
    expect(await canFill(`/a/${html.body.id}`, owner.cookie)).toBe(false);
    // Filling in saves through the editor's endpoint: a new version, and an old one is not filled in.
    const saved = await SELF.fetch(`${ORIGIN}/a/${md.body.id}/edit`, {
      method: "POST",
      headers: { cookie: editor.cookie, origin: ORIGIN, "content-type": "application/json", "x-csrf": editor.csrf },
      body: JSON.stringify({ base_version: 1, title: "Form", markdown: "# Form\n\n{{field: 山田}}\n", merge: true }),
    });
    expect(await saved.json()).toMatchObject({ version: 2, merged: false });
    expect(await canFill(`/a/${md.body.id}/v/1`, owner.cookie)).toBe(false);
    expect(await canFill(`/a/${md.body.id}`, owner.cookie)).toBe(true);
  });

  it("saves by itself: one line in the feed and one notification for a person's sitting, and the merged text back", async () => {
    const device = await createDevice("laptop");
    const owner = await sessionCookie("root");
    const editor = await sessionCookie("viewer");
    const other = await sessionCookie("viewer");
    for (const who of [editor, other])
      await browserPost("/projects/Auto/members", owner.cookie, { csrf: owner.csrf, user: who.userId, role: "editor" });
    const page = await publish(
      device,
      { "index.md": "# Form\n\nName: {{field}}\n\nCity: {{field}}\n" },
      { project: "Auto", title: "Form", entry: "index.md" },
    );
    const id = page.body.id;
    expect((await browserPost("/watch", owner.cookie, { csrf: owner.csrf, page: id })).status).toBe(303);
    const save = async (who: { cookie: string; csrf: string }, base: number, markdown: string, autosave = true) => {
      const res = await SELF.fetch(`${ORIGIN}/a/${id}/edit`, {
        method: "POST",
        headers: { cookie: who.cookie, origin: ORIGIN, "content-type": "application/json", "x-csrf": who.csrf },
        body: JSON.stringify({ base_version: base, title: "Form", markdown, merge: true, autosave }),
      });
      return {
        status: res.status,
        body: (await res.json()) as { version?: number; merged?: boolean; markdown?: string },
      };
    };
    const feed = async () =>
      (
        await env.DB.prepare(
          "select actor_user, version from activity where artifact_id = ? and kind = 'updated' order by at, version",
        )
          .bind(id)
          .all<{ actor_user: string | null; version: number }>()
      ).results;
    const told = async () =>
      (await env.DB.prepare(
        "select count(*) as n from notifications n join activity v on v.id = n.activity_id where n.user_id = ? and v.artifact_id = ?",
      )
        .bind(owner.userId, id)
        .first<{ n: number }>())!.n;

    // The editor fills in the name in two pauses: two versions, one "updated" that says the last.
    expect(await save(editor, 1, "# Form\n\nName: {{field: 山}}\n\nCity: {{field}}\n")).toEqual({
      status: 200,
      body: { version: 2, merged: false },
    });
    expect(await save(editor, 2, "# Form\n\nName: {{field: 山田}}\n\nCity: {{field}}\n")).toEqual({
      status: 200,
      body: { version: 3, merged: false },
    });
    expect(await feed()).toEqual([{ actor_user: editor.userId, version: 3 }]);
    expect(await told()).toBe(1);

    // Someone else's save is a line of its own; the editor's next autosave, against version 3, is
    // merged with it, and the answer carries the merged text for the page to go on from.
    expect((await save(other, 3, "# Form\n\nName: {{field: 山田}}\n\nCity: {{field: 大阪}}\n")).body.version).toBe(4);
    const merged = await save(editor, 3, "# Form\n\nName: {{field: 山田 太郎}}\n\nCity: {{field}}\n");
    expect(merged).toEqual({
      status: 200,
      body: { version: 5, merged: true, markdown: "# Form\n\nName: {{field: 山田 太郎}}\n\nCity: {{field: 大阪}}\n" },
    });
    expect(await feed()).toEqual([
      { actor_user: editor.userId, version: 3 },
      { actor_user: other.userId, version: 4 },
      { actor_user: editor.userId, version: 5 },
    ]);

    // A save from the editor's Save button is its own line, and so is an autosave after a long pause.
    await save(editor, 5, "# Form\n\nName: {{field: 山田 太郎}}\n\nCity: {{field: 大阪市}}\n", false);
    expect((await feed()).length).toBe(4);
    await env.DB.prepare("update activity set at = ? where artifact_id = ?")
      .bind(new Date(Date.now() - 31 * 60 * 1000).toISOString(), id)
      .run();
    await save(editor, 6, "# Form\n\nName: {{field: 山田 太郎}}\n\nCity: {{field: 大阪府大阪市}}\n");
    expect((await feed()).map((r) => r.version)).toEqual([3, 4, 5, 6, 7]);
    // An agent's publish is not taken over by the next autosave either.
    await publish(
      device,
      { "index.md": "# Form\n\nName: {{field: 山田 太郎}}\n\nCity: {{field: 大阪府大阪市}}\n\nMore\n" },
      { id, title: "Form", entry: "index.md" },
    );
    await save(editor, 8, "# Form\n\nName: {{field: 山田 太郎}}\n\nCity: {{field: 大阪府大阪市}}\n\nMore {{field}}\n");
    expect((await feed()).map((r) => r.version)).toEqual([3, 4, 5, 6, 7, 8, 9]);
  });
  it("puts what two have filled in together field by field, however near the fields are, and asks only about the same one", async () => {
    const device = await createDevice("laptop");
    const [mika, rin] = [await sessionCookie("root"), await sessionCookie("root")];
    const LIST =
      "| What | Who |\n|---|---|\n| Bread | {{field}} |\n| Salt | {{field}} |\n| Water | {{field}} |\n\n- [ ] Rope\n- [ ] Lamp\n";
    const page = await publish(device, { "index.md": LIST }, { title: "Trip", entry: "index.md" });
    const id = page.body.id as string;
    const fill = async (who: { cookie: string; csrf: string }, base: number, markdown: string) => {
      const res = await SELF.fetch(`${ORIGIN}/a/${id}/edit`, {
        method: "POST",
        headers: { cookie: who.cookie, origin: ORIGIN, "content-type": "application/json", "x-csrf": who.csrf },
        body: JSON.stringify({ base_version: base, markdown, merge: true, autosave: true }),
      });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const with_ = (md: string, values: Record<number, string | boolean>) =>
      withValues(md, fieldsIn(md), new Map(Object.entries(values).map(([n, value]) => [Number(n), value])));
    // Neighbouring rows, and a box next to another one: nobody collides.
    expect((await fill(mika, 1, with_(LIST, { 1: "Mika" }))).body).toMatchObject({ version: 2, merged: false });
    const second = await fill(rin, 1, with_(LIST, { 0: "Rin", 3: true }));
    const both = with_(LIST, { 0: "Rin", 1: "Mika", 3: true });
    expect(second).toEqual({ status: 200, body: { version: 3, merged: true, markdown: both } });
    // An agent has written something else around the fields meanwhile.
    const around = both.replace("| What | Who |", "| What to bring | Who |");
    expect(
      (await publish(device, { "index.md": around }, { id, title: "Trip", entry: "index.md" })).status,
    ).toBeLessThan(300);
    const third = await fill(mika, 2, with_(with_(LIST, { 1: "Mika" }), { 1: "Mika and Noa", 4: true }));
    expect(third.body).toMatchObject({ version: 5, markdown: with_(around, { 1: "Mika and Noa", 4: true }) });
    // The same field, filled in by both in different ways: the second is asked, and gets the text as it is now.
    const now = third.body["markdown"] as string;
    const clash = await fill(rin, 3, with_(both, { 1: "Rin too", 2: "Rin" }));
    expect(clash).toMatchObject({ status: 409, body: { current_version: 5, by: "Owner", markdown: now, fields: [1] } });
    expect(clash.body).not.toHaveProperty("yours");
    // Whoever saved that version themselves, in another tab, is told that it is theirs.
    const own = await fill(mika, 3, with_(both, { 1: "Mika alone" }));
    expect(own).toMatchObject({ status: 409, body: { current_version: 5, by: "Owner", yours: true, fields: [1] } });
    // With what stands there now they say what stays.
    expect((await fill(rin, 5, with_(now, { 1: "Rin too", 2: "Rin" }))).body).toMatchObject({
      version: 6,
      merged: false,
    });
    // The same value from both is no clash.
    const same = await fill(mika, 5, with_(now, { 2: "Rin" }));
    expect(same).toMatchObject({ status: 200, body: { version: 6, merged: true } });
  });

  it("asks which one stays in words that the two answers take up, with a name and without one", () => {
    const [en, ja] = [PAGE_SCRIPT_WORDS.en, PAGE_SCRIPT_WORDS.ja];
    // The site does not always say who the other one was: then it is "someone" in all three places.
    expect(en.sameField("", "Bread", "Rye", 0)).toContain("someone filled in “Bread”");
    expect([en.keepMine, en.takeTheirs("Mika"), en.takeTheirs("")]).toEqual([
      "Keep mine",
      "Take Mika’s",
      "Take theirs",
    ]);
    expect([en.tookTheirs("Mika"), en.tookTheirs("")]).toEqual([
      "It stays as Mika filled it in.",
      "It stays as someone else filled it in.",
    ]);
    // 「どちらを残しますか。」: both answers say which one is kept.
    expect(ja.sameField("", "パン", "ライ麦", 0)).toContain(
      "ほかの人も同じ時に、「パン」に「ライ麦」と書き込みました。どちらを残しますか。",
    );
    expect([ja.keepMine, ja.takeTheirs("Mika"), ja.takeTheirs("")]).toEqual([
      "自分のを残す",
      "Mikaのを残す",
      "ほかの人のを残す",
    ]);
    expect([ja.tookTheirs("Mika"), ja.tookTheirs("")]).toEqual([
      "Mikaが書き込んだものを残しました。",
      "ほかの人が書き込んだものを残しました。",
    ]);
  });
});
