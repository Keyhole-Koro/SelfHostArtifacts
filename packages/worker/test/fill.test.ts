import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { DOC_JS, FILL_CORE } from "../src/doc.ts";
import { ORIGIN, browserGet, browserPost, createDevice, publish, sessionCookie } from "./helpers.ts";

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
  markFillables(md: string, fills: Fill[]): string;
}
// The same functions the page runs (they are part of doc.js).
const core = new Function(`${FILL_CORE}; return { fillables, fieldText, writeFillables, markFillables };`)() as Core;
const fields = (md: string) => core.fillables(md).filter((f) => f.kind === "field").map((f) => f.value);
const checks = (md: string) => core.fillables(md).filter((f) => f.kind === "check").map((f) => f.checked);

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
    expect(found.map((f) => f.kind)).toEqual(["field", "field", "field", "field", "check", "check", "field", "check", "check", "check"]);
    expect(fields(md)).toEqual(["", "大阪市", "山田 太郎", "", "2026-12-10"]);
    expect(checks(md)).toEqual([false, true, true, false, false]);
    // Each range is exactly the text it stands for.
    for (const f of found) expect(md.slice(f.start, f.end)).toMatch(f.kind === "field" ? /^\{\{.*\}\}$/ : /^\[[ xX]\]$/);
  });

  it("leaves code alone: fenced blocks and code spans", () => {
    const md = ["Show `{{field}}` like this:", "", "```", "{{field}}", "- [ ] in code", "```", "", "~~~~md", "{{field: x}}", "~~~~", "", "Real: {{field}}"].join("\n");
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
    const out = core.writeFillables(md, fills, new Map<number, string | boolean>([[1, tricky], [2, true], [3, false], [4, "  "]]));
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
    for (const v of ["{{field}}", "}}", "\\", "\\}", "|", "a\\|b", "{", "x}", "末尾\\", "  spaced  out  "]) {
      const md = `| x | {{field}} |\nafter`;
      const out = core.writeFillables(md, core.fillables(md), new Map([[0, v]]));
      expect(fields(out), JSON.stringify(v)).toEqual([v.trim()]);
      expect(out.endsWith("|\nafter"), JSON.stringify(v)).toBe(true);
    }
  });

  it("marks each field and checkbox for the renderer, and the page runs these same functions", () => {
    const md = "- [ ] box {{field: v}}\n";
    const marked = core.markFillables(md, core.fillables(md));
    expect(marked).toBe("- [ ] 0box 1\n");
    expect(DOC_JS).toContain(FILL_CORE);
    for (const type of ["artifact:fill-on", "artifact:fill-get", "artifact:fill-markdown", "artifact:fill-reset", "artifact:fill-dirty"]) expect(DOC_JS).toContain(type);
  });

  it("offers filling in on the latest version of a Markdown page, to the people who may edit it", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const editor = await sessionCookie("viewer");
    const reader = await sessionCookie("viewer");
    await browserPost("/projects/Fill/members", owner.cookie, { csrf: owner.csrf, user: editor.userId, role: "editor" });
    await browserPost("/projects/Fill/members", owner.cookie, { csrf: owner.csrf, user: reader.userId, role: "viewer" });
    const md = await publish(device, { "index.md": "# Form\n\n{{field}}\n" }, { project: "Fill", title: "Form", entry: "index.md" });
    const html = await publish(device, { "index.html": "<p>x</p>" }, { project: "Fill" });
    const bar = async (path: string, cookie: string) => (await (await browserGet(path, cookie)).text()).includes('id="fill-bar"');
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
});
