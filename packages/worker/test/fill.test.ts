import { describe, expect, it } from "@artifact/testing";
import { DOC_JS, FILL_CORE } from "../src/render/doc.ts";
import { browserGet, browserPost, createDevice, ORIGIN, publish, sessionCookie } from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

interface Fill {
  kind: "field" | "check";
  start: number;
  end: number;
  value?: string;
  checked?: boolean;
}
interface Core {
  fillables(md: string): Fill[];
  fieldText(value: string): string;
  writeFillables(md: string, fills: Fill[], changes: Map<number, string | boolean>): string;
  markFillables(md: string, fills: Fill[], key: string): string;
  fillSpots(md: string, fills: Fill[]): string[];
}
// The same functions the page runs (they are part of doc.js).
const core = new Function(
  `${FILL_CORE}; return { fillables, fieldText, writeFillables, markFillables, fillSpots };`,
)() as Core;
const fields = (md: string) =>
  core
    .fillables(md)
    .filter((f) => f.kind === "field")
    .map((f) => f.value);
const checks = (md: string) =>
  core
    .fillables(md)
    .filter((f) => f.kind === "check")
    .map((f) => f.checked);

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
    const found = core.fillables(md);
    expect(found.map((f) => f.kind)).toEqual([
      "field",
      "field",
      "field",
      "field",
      "check",
      "check",
      "field",
      "check",
      "check",
      "check",
    ]);
    expect(fields(md)).toEqual(["", "大阪市", "山田 太郎", "", "2026-12-10"]);
    expect(checks(md)).toEqual([false, true, true, false, false]);
    // Each range is exactly the text it stands for.
    for (const f of found)
      expect(md.slice(f.start, f.end)).toMatch(f.kind === "field" ? /^\{\{.*\}\}$/ : /^\[[ xX]\]$/);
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
    expect(core.fillables(md).map((f) => md.slice(f.start, f.end))).toEqual(["{{field}}"]);
    expect(core.fillables(md)[0]!.start).toBe(md.lastIndexOf("{{field}}"));
  });

  it("reads escaped values, and fields the rich editor saved with escaped braces", () => {
    expect(fields(String.raw`{{field: a\|b\}c\\d}}`)).toEqual(["a|b}c\\d"]);
    expect(fields(String.raw`\{\{field: 1 \* 2 \_ 3\}\} and \{\{field\}\}`)).toEqual(["1 * 2 _ 3", ""]);
    // A brace the writer did not escape ends the field where it can: not taken as a field at all.
    expect(fields("{{field: x}y}}")).toEqual([]);
  });

  it("writes only the changed places back, escaped, and reads them back the same", () => {
    const md = "| a | {{field:  keep  me }} |\n| b | {{field}} |\n\n- [ ] one\n- [x] two\n\nText {{field: old}} end\n";
    const fills = core.fillables(md);
    const tricky = "a|b } c\\d\nnext line";
    const out = core.writeFillables(
      md,
      fills,
      new Map<number, string | boolean>([
        [1, tricky],
        [2, true],
        [3, false],
        [4, "  "],
      ]),
    );
    expect(out).toBe(String.raw`| a | {{field:  keep  me }} |
| b | {{field: a\|b \} c\\d next line}} |

- [x] one
- [ ] two

Text {{field}} end
`);
    expect(fields(out)).toEqual(["keep  me", "a|b } c\\d next line", ""]);
    expect(checks(out)).toEqual([true, false]);
    // Nothing changed: the text stays as it was, to the byte.
    expect(core.writeFillables(md, fills, new Map())).toBe(md);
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
      const md = `| {{field}} | {{field}} |\nafter`;
      const out = core.writeFillables(
        md,
        core.fillables(md),
        new Map([
          [0, v],
          [1, v],
        ]),
      );
      expect(fields(out), JSON.stringify(v)).toEqual([v.trim(), v.trim()]);
      expect(out.endsWith("|\nafter"), JSON.stringify(v)).toBe(true);
    }
    // One that was written with its backticks as they are, by hand or before they were escaped, is read whole too.
    expect(fields("{{field: run `npm test` first}}")).toEqual(["run `npm test` first"]);
    // An escaped backtick begins no code span, and a backslash in one escapes nothing.
    expect(fields("\\`{{field: a}}\\` and `\\`{{field: b}}`")).toEqual(["a", "b"]);
  });

  it("knows each place by its line and the heading before it, whatever is filled in", () => {
    const spots = (md: string) => core.fillSpots(md, core.fillables(md));
    const list = "## Shopping\n\n- [ ] milk {{field}}\n- [x] eggs\n\n## Trip\n\n- [ ] milk {{field: 2}}\n";
    expect(new Set(spots(list)).size).toBe(4 - 1); // the two on one line are told apart by their order alone
    expect(
      spots(list.replace("[ ] milk {{field}}", "[x] milk {{field: 6 | 7}}").replace("[x] eggs", "[ ] eggs")),
    ).toEqual(spots(list));
    expect(spots(list.replace("## Trip\n", "## Trip\n\nSome words.\n"))).toEqual(spots(list));
    for (const [from, to] of [
      ["eggs", "tea"],
      ["## Trip", "## Party"],
      ["- [x] eggs\n", ""],
      ["- [ ] milk {{field}}\n- [x] eggs", "- [x] eggs\n- [ ] milk {{field}}"],
    ] as const)
      expect(spots(list.replace(from, to)), to).not.toEqual(spots(list));
  });

  it("serves doc.js as JavaScript that parses", () => {
    // The script is assembled from strings: a stray character breaks every Markdown page.
    expect(() => new Function(DOC_JS)).not.toThrow();
  });

  it("marks each field and checkbox for the renderer, and the page runs these same functions", () => {
    const md = "- [ ] box {{field: v}}\n";
    // The key is made for each reader, so a page's text cannot write a mark itself.
    const marked = core.markFillables(md, core.fillables(md), "77");
    expect(marked).toBe("- [ ] \ue002770\ue003box \ue000771\ue001\n");
    expect(DOC_JS).toContain(FILL_CORE);
    for (const type of ["artifact:fill-on", "artifact:fill-change", "artifact:fill-saved", "artifact:fill-stale"])
      expect(DOC_JS).toContain(type);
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
    const bar = async (path: string, cookie: string) =>
      (await (await browserGet(path, cookie)).text()).includes('id="fill-bar"');
    expect(await bar(`/a/${md.body.id}`, owner.cookie)).toBe(true);
    expect(await bar(`/a/${md.body.id}`, editor.cookie)).toBe(true);
    expect(await bar(`/a/${md.body.id}`, reader.cookie)).toBe(false);
    expect(await bar(`/a/${html.body.id}`, owner.cookie)).toBe(false);
    // Filling in saves through the editor's endpoint: a new version, and an old one offers no bar.
    const saved = await SELF.fetch(`${ORIGIN}/a/${md.body.id}/edit`, {
      method: "POST",
      headers: { cookie: editor.cookie, origin: ORIGIN, "content-type": "application/json", "x-csrf": editor.csrf },
      body: JSON.stringify({ base_version: 1, title: "Form", markdown: "# Form\n\n{{field: 山田}}\n", merge: true }),
    });
    expect(await saved.json()).toEqual({ version: 2, merged: false });
    expect(await bar(`/a/${md.body.id}/v/1`, owner.cookie)).toBe(false);
    expect(await bar(`/a/${md.body.id}`, owner.cookie)).toBe(true);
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
});
