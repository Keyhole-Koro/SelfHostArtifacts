import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { DOC_JS, EDITOR_JS, docHtml, editorHtml } from "../src/doc.ts";
import { Channel, openTab, parse, type El, type Port, type Tab } from "./browser.ts";
import { ORIGIN, browserGet, browserPost, createDevice, publish, sessionCookie, signedFetch, tokenOf } from "./helpers.ts";

type Who = { cookie: string; csrf: string; userId: string };

/**
 * Opens one of our pages as `who`; what its scripts send to `watch` is kept, with the answers of the site.
 * before: called for each of those, and may answer in place of the site.
 */
async function open(path: string, who: Who, watch: string, before?: () => Response | undefined, more: Record<string, unknown> = {}): Promise<{ tab: Tab; frame: El; token: string; sent: any[] }> {
  const sent: any[] = [];
  const html = await (await browserGet(path, who.cookie)).text();
  const tab = openTab(html, `${ORIGIN}${path}`, async (url, init) => {
    if (init?.method === "POST" && url.endsWith(watch)) {
      sent.push(JSON.parse(String(init.body)));
      const instead = before?.();
      if (instead) return instead;
    }
    return SELF.fetch(new URL(url, `${ORIGIN}${path}`).href, { method: init?.method, body: init?.body, headers: { ...(init?.headers as Record<string, string>), cookie: who.cookie, origin: ORIGIN } });
  }, more);
  const frame = tab.root.querySelector("iframe")!;
  return { tab, frame, token: tokenOf(frame.getAttribute("src")!), sent };
}

/** What a document in the frame does first: it opens a line, with the token it knows. */
function line(tab: Tab, frame: El, token: string): Port {
  const { port1, port2 } = new Channel();
  tab.message({ type: "artifact:line", token }, frame.contentWindow, [port2]);
  return port1;
}

describe("a page and the document in its frame", () => {
  it("fills in only the boxes that the renderer made of the page's own text", async () => {
    const forged = (i: number) => `\ue000${i}\ue001 &#xe000;${i}&#xe001; \ue002${i}\ue003`;
    const md = [
      "Name: {{field}}",
      "- [ ] pay the bill",
      "- [ ] water the plants",
      `${forged(0)} <input type="checkbox" data-fill="1" checked> <span class="fill" data-fill="0">mine</span>`,
      "{{include /a/0123456789abcdef}}",
    ].join("\n");
    const inc = `Theirs: {{field: x}}\n- [x] theirs\n${forged(0)} <input type="checkbox" data-fill="1" checked>`;
    // The renderer, as far as this text goes: it lets HTML through, as DOMPurify does with these elements.
    let macro: any;
    const marked = {
      use: (o: any) => (macro = o.extensions[0]),
      parse: (text: string) =>
        text.split("\n").map((l) => {
          const task = /^- \[([ x])\] (.*)$/.exec(l), m = macro.tokenizer(l);
          return m ? macro.renderer(m) : task ? `<ul><li><input ${task[1] === "x" ? 'checked="" ' : ""}disabled="" type="checkbox"> ${task[2]}</li></ul>` : `<p>${l}</p>`;
        }).join("\n"),
    };
    const told: { data: any; ports: Port[] }[] = [];
    const parent = { postMessage: (data: any, _to: string, ports: Port[] = []) => told.push({ data, ports }) };
    const tab = openTab(docHtml("index.md", true), `${ORIGIN}/c/the-token/!artifact/doc.html`, async (url) =>
      url.endsWith("macros.json") ? Response.json({ include: { "/a/0123456789abcdef": { title: "Theirs", href: "/a/0123456789abcdef", markdown: inc } } }) : new Response(md),
    { parent, marked, DOMPurify: { sanitize: (html: string) => html } });
    const done = tab.run(`return ${DOC_JS}`) as Promise<void>;
    // The line is opened before anything of the page is shown, so before a link in it can be clicked.
    expect(told.map((m) => m.data)).toEqual([{ type: "artifact:line", token: "the-token" }]);
    expect(tab.root.querySelectorAll("input")).toEqual([]);
    await done;
    const port = told[0]!.ports[0]!, heard = port.listen();
    port.postMessage({ type: "artifact:fill-on", version: 1 });
    const boxes = tab.root.querySelectorAll('input[type="checkbox"]');
    expect(boxes.map((b) => !b.disabled)).toEqual([true, true, true, false, true]); // the page's, one of its text, the embedded page's and one of its text
    expect(tab.root.querySelectorAll("textarea").length).toBe(1);
    // The owner ticks "water the plants": nothing else changes, whatever the text put on the page.
    boxes[1]!.checked = true;
    boxes[1]!.fire("change");
    expect(heard.at(-1)).toEqual({ type: "artifact:fill-change", version: 1, count: 1, markdown: md.replace("- [ ] water", "- [x] water") });
    // Boxes that the text or the embedded page made do not count, ticked or not.
    for (const b of boxes.slice(2)) {
      b.checked = !b.checked;
      b.fire("change");
    }
    expect(heard.at(-1).markdown).toBe(md.replace("- [ ] water", "- [x] water"));
  });

  it("saves what the page it opened says, and nothing from another one in the same frame", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const { body } = await publish(device, { "index.md": "Secret passage\n\n{{field}}\n" }, { title: "Form", entry: "index.md" });
    await browserPost(`/a/${body.id}/comments`, owner.cookie, { csrf: owner.csrf, body: "hm", quote: "Secret passage" });
    const { tab, frame, token, sent } = await open(`/a/${body.id}`, owner, "/edit");
    const change = { type: "artifact:fill-change", version: 1, count: 1, markdown: "Written by someone else\n" };
    // Another page in the frame has the same window, and does not know the token.
    tab.message({ type: "artifact:ready" }, frame.contentWindow);
    tab.message(change, frame.contentWindow);
    const stranger = line(tab, frame, "another-token"), told = stranger.listen();
    stranger.postMessage(change);
    await tab.tick(5000);
    expect(sent).toEqual([]);
    expect(told).toEqual([]);
    expect(frame.contentWindow!.got.filter((m) => m.type === "artifact:highlight")).toEqual([]);
    // The page itself does: it may be filled in, what it says is saved, and it hears of the comments.
    const page = line(tab, frame, token), heard = page.listen();
    expect(heard).toEqual([{ type: "artifact:fill-on", version: 1 }]);
    tab.message({ type: "artifact:ready", token }, frame.contentWindow);
    page.postMessage({ ...change, markdown: "Secret passage\n\n{{field: Kim}}\n" });
    await tab.tick(5000);
    expect(sent).toEqual([{ base_version: 1, markdown: "Secret passage\n\n{{field: Kim}}\n", merge: true, autosave: true }]); // and no title
    expect(heard.at(-1)).toMatchObject({ type: "artifact:fill-saved", version: 2 });
    expect(frame.contentWindow!.got.filter((m) => m.type === "artifact:highlight").map((m) => m.quotes[0].text)).toEqual(["Secret passage"]);
    // A file of the page, opened in the frame by a link, knows the token too, but the line is taken.
    const file = line(tab, frame, token), late = file.listen();
    file.postMessage({ ...change, version: 2 });
    await tab.tick(5000);
    expect(late).toEqual([]);
    expect(sent.length).toBe(1);
    expect(tab.get("fill-reload").hidden).toBe(false);
  });

  it("takes what others filled in meanwhile, and asks for the reload when they changed the items themselves", async () => {
    /** A page with these boxes, of which the reader ticks one; then it hears what was saved. */
    const after = async (md: string, tick: number, saved: string) => {
      const told: { data: any; ports: Port[] }[] = [];
      const marked = { use() {}, parse: (text: string) => text.split("\n").map((l) => l.replace(/^- \[([ x])\] (.*)$/, (_, x, rest) => `<ul><li><input ${x === "x" ? 'checked="" ' : ""}type="checkbox"> ${rest}</li></ul>`)).join("\n") };
      const tab = openTab(docHtml("index.md", true), `${ORIGIN}/c/the-token/!artifact/doc.html`, async () => new Response(md), {
        parent: { postMessage: (data: any, _to: string, ports: Port[] = []) => told.push({ data, ports }) }, marked, DOMPurify: { sanitize: (html: string) => html },
      });
      await tab.run(`return ${DOC_JS}`);
      const port = told[0]!.ports[0]!, heard = port.listen(), boxes = tab.root.querySelectorAll('input[type="checkbox"]');
      port.postMessage({ type: "artifact:fill-on", version: 1 });
      boxes[tick]!.checked = true;
      boxes[tick]!.fire("change");
      port.postMessage({ type: "artifact:fill-saved", version: 3, markdown: saved });
      return { said: heard.at(-1), ticked: boxes.map((b) => b.checked) };
    };
    const list = "- [ ] milk\n- [ ] eggs\n- [ ] tea\n";
    // Someone else ticked "tea": it shows here, and nothing is left to save.
    const both = list.replace("[ ] eggs", "[x] eggs").replace("[ ] tea", "[x] tea");
    expect(await after(list, 1, both)).toEqual({ said: { type: "artifact:fill-change", version: 3, count: 0, markdown: both }, ticked: [false, true, true] });
    // Someone else put "bread" first and took "tea" out: the second box is "milk" by now, which nobody ticked.
    expect((await after(list, 1, "- [ ] bread\n- [ ] milk\n- [x] eggs\n")).said).toEqual({ type: "artifact:fill-stale" });
  });

  it("goes on saving what was filled in when the page opens in its frame once more, and asks for the reload after that", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const form = (name: string, city: string) => `Name: {{field${name && `: ${name}`}}}\n\nCity: {{field${city && `: ${city}`}}}\n`;
    const made = async () => (await publish(device, { "index.md": form("", "") }, { title: "Form", entry: "index.md" })).body.id as string;
    const saved = async (id: string) => (await signedFetch(device, "GET", `/api/v1/artifacts/${id}/files/index.md`)).text();
    const change = (version: number, name: string, city = "") => ({ type: "artifact:fill-change", version, count: 1, markdown: form(name, city) });
    const bar = (tab: Tab) => [tab.get("fill-status").textContent, !tab.get("fill-retry").hidden, !tab.get("fill-reload").hidden];
    const AGAIN = ["The page was opened again here. Reload to go on filling it in.", false, true];

    // The site is down, and a link in the page and the Back button open the page in the frame once more.
    let id = await made(), before: (() => Response | undefined) | undefined = () => new Response("down", { status: 500 });
    let { tab, frame, token, sent } = await open(`/a/${id}`, owner, "/edit", () => before?.());
    line(tab, frame, token).postMessage(change(1, "Kim"));
    await tab.tick(5000);
    const failed = bar(tab);
    expect(failed).toEqual([expect.stringMatching(/^Not saved yet/), true, false]);
    line(tab, frame, token);
    await tab.tick(5000);
    expect(bar(tab)).toEqual(failed);
    before = undefined;
    tab.get("fill-retry").fire("click");
    await tab.tick(0);
    expect(await saved(id)).toBe(form("Kim", ""));
    expect(bar(tab)).toEqual(AGAIN);

    // It happens while a save is on its way: what was typed since is saved too.
    id = await made();
    before = () => {
      before = undefined;
      page.postMessage(change(1, "Kim Lee"));
      line(tab, frame, token);
      return undefined;
    };
    ({ tab, frame, token, sent } = await open(`/a/${id}`, owner, "/edit", () => before?.()));
    let page = line(tab, frame, token);
    page.postMessage(change(1, "Kim"));
    await tab.tick(5000);
    expect(sent.map((s) => [s.base_version, s.markdown])).toEqual([[1, form("Kim", "")], [2, form("Kim Lee", "")]]);
    expect(await saved(id)).toBe(form("Kim Lee", ""));
    expect(bar(tab)).toEqual(AGAIN);

    // A conflict stays said: its text is not saved, and reloading would lose it.
    id = await made();
    ({ tab, frame, token } = await open(`/a/${id}`, owner, "/edit"));
    page = line(tab, frame, token);
    await publish(device, { "index.md": form("Sam", "") }, { id, title: "Form", entry: "index.md", base_version: 1 });
    page.postMessage(change(1, "Kim"));
    await tab.tick(5000);
    const conflict = bar(tab);
    expect(conflict).toEqual([expect.stringMatching(/^Not saved: /), false, true]);
    line(tab, frame, token);
    await tab.tick(5000);
    expect(bar(tab)).toEqual(conflict);
  });

  it("shows the version that the page names, when the Back button opened the frame at an earlier address", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const visit = async (path: string) => {
      const { tab, frame, token } = await open(path, owner, "/lease");
      const say = async (from: string) => {
        tab.message({ type: "artifact:ready", token: from }, frame.contentWindow);
        await tab.tick(0);
        return { sentTo: frame.contentWindow!.went.splice(0), marked: frame.contentWindow!.got.splice(0).filter((m) => m.type === "artifact:highlight").length };
      };
      return { say, token, its: `${ORIGIN}${frame.getAttribute("src")}` };
    };
    const html = (await publish(device, { "index.html": "<p>One</p>" }, { title: "Plain" })).body.id;
    const md = (await publish(device, { "index.md": "{{field}}\n" }, { title: "Form", entry: "index.md" })).body.id;
    const [htmlFirst, mdFirst] = [await visit(`/a/${html}`), await visit(`/a/${md}`)];

    // The same version at the address of an earlier visit: the reader keeps their place in it. A text that is
    // filled in goes back to its own address, the only one it is saved from.
    let now = await visit(`/a/${html}`);
    expect(await now.say(htmlFirst.token)).toEqual({ sentTo: [], marked: 1 });
    expect(await now.say(now.token)).toEqual({ sentTo: [], marked: 1 });
    now = await visit(`/a/${md}`);
    expect(await now.say(mdFirst.token)).toEqual({ sentTo: [now.its], marked: 0 });
    expect(await now.say(now.token)).toEqual({ sentTo: [], marked: 1 });

    // Another version by now: the page says v2, so v2 is what the frame shows, at the place in the address.
    await publish(device, { "index.html": "<p>Two</p>" }, { id: html, title: "Plain", base_version: 1 });
    now = await visit(`/a/${html}#there`);
    expect(await now.say(htmlFirst.token)).toEqual({ sentTo: [`${now.its}#there`], marked: 0 });
    expect(await now.say(now.token)).toEqual({ sentTo: [], marked: 1 });
    now = await visit(`/a/${html}/v/1`);
    expect(await now.say(htmlFirst.token)).toEqual({ sentTo: [], marked: 1 });
    // Another page in the frame, or one of nobody's, is left alone: the reader followed a link to it.
    for (const other of [mdFirst.token, "another-token"]) expect(await now.say(other)).toEqual({ sentTo: [], marked: 0 });
  });

  it("sends, settles and deletes a comment without opening the page again, so the page in the frame stays as it is", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const { body } = await publish(device, { "index.html": "<p>The ring holds thirty-two slots.</p>" }, { title: "Read far down" });
    const said: string[] = [];
    const { tab, frame, token } = await open(`/a/${body.id}`, owner, "/lease", undefined, { alert: (text: string) => said.push(text) });
    const { got, went } = frame.contentWindow!;
    const panel = tab.get("comments");
    /** Sends a form of the panel as its button does; says whether the browser was kept from sending it, which opens the page again. */
    const send = async (form: El) => {
      let kept = false;
      form.fire("submit", { defaultPrevented: false, preventDefault: () => (kept = true) });
      await tab.tick(0);
      return kept;
    };
    /** The page in the frame answers "artifact:ready?" as nav.js does; returns the passages it is told then. */
    const marked = async () => {
      expect(got.splice(0).filter((m) => m.type === "artifact:ready?").length).toBe(1);
      tab.message({ type: "artifact:ready", token }, frame.contentWindow);
      await tab.tick(0);
      return got.splice(0).filter((m) => m.type === "artifact:highlight").flatMap((m) => m.quotes.map((q: { text: string }) => q.text));
    };
    const threads = () => panel.querySelectorAll("article").map((x) => [x.querySelector(".c-body")!.textContent, x.classList.contains("settled")]);
    got.splice(0);

    // A comment on a passage: it shows beside the page, is counted and marked, and its writer watches the page.
    tab.get("c-quote").value = "thirty-two slots";
    tab.get("c-body").value = "Is it 32?";
    expect(await send(tab.get("c-body").form!)).toBe(true);
    expect(threads()).toEqual([["Is it 32?", false]]);
    expect(tab.get("comments-toggle").querySelector(".count")!.textContent).toBe("1");
    expect(tab.root.querySelectorAll("[data-watch] button").map((b) => b.textContent)).toEqual(["✓ Watching", "✓ Watching"]);
    expect(await marked()).toEqual(["thirty-two slots"]);
    expect([tab.get("c-body").value, tab.get("c-quote").value]).toEqual(["", ""]);
    // A reply, in the form that came with the answer; then the thread is settled, and its passage no longer marked.
    const reply = panel.querySelector("article details form")!;
    reply.querySelector("textarea")!.value = "Yes, 32.";
    expect(await send(reply)).toBe(true);
    expect(panel.querySelectorAll(".c-body").map((b) => b.textContent)).toEqual(["Is it 32?", "Yes, 32."]);
    expect(await marked()).toEqual(["thirty-two slots"]);
    expect(await send(panel.querySelector("article form.inline")!)).toBe(true);
    expect(threads()).toEqual([["Is it 32?", true]]);
    expect(tab.get("comments-toggle").querySelector(".count")).toBe(null);
    expect(await marked()).toEqual([]);
    // What the site refuses is said, and what was written stays; a form the reader takes back (data-confirm) is not sent.
    tab.get("c-body").value = "Not sent";
    tab.get("c-body").form!.querySelector('input[name="csrf"]')!.value = "stale";
    expect(await send(tab.get("c-body").form!)).toBe(true);
    expect(said).toEqual(["The form expired. Go back and reload the page."]);
    expect(tab.get("c-body").value).toBe("Not sent");
    const remove = panel.querySelector("article .c-actions form[data-confirm]")!;
    remove.fire("submit", { defaultPrevented: true, preventDefault() {} });
    await tab.tick(0);
    expect(threads().length).toBe(1);
    expect(await send(remove)).toBe(true);
    expect(threads()).toEqual([]);
    // All along the frame was sent nowhere, and it is the frame the page was opened with.
    expect(went).toEqual([]);
    expect(tab.root.querySelector("iframe")).toBe(frame);
    expect(tokenOf(frame.getAttribute("src")!)).toBe(token);

    // Signed out meanwhile: the site answers with the page to sign in on, and this page is opened again, which leads there and back.
    let again = 0;
    const late = await open(`/a/${body.id}`, owner, "/lease", undefined, {
      fetch: async () => new Response("<html><body><h1>Sign in</h1></body></html>"),
      location: Object.assign(new URL(`${ORIGIN}/a/${body.id}`), { reload: () => again++ }),
    });
    late.tab.get("c-body").value = "Too late";
    late.tab.get("c-body").form!.fire("submit", { defaultPrevented: false, preventDefault() {} });
    await late.tab.tick(0);
    expect(again).toBe(1);

    // On an older version the browser sends the form: the comment is on the latest one, which the answer opens.
    await publish(device, { "index.html": "<p>The ring holds sixty-four slots.</p>" }, { id: body.id, title: "Read far down", base_version: 1 });
    const old = await open(`/a/${body.id}/v/1`, owner, "/lease");
    let kept = false;
    old.tab.get("c-body").form!.fire("submit", { defaultPrevented: false, preventDefault: () => (kept = true) });
    await old.tab.tick(0);
    expect(kept).toBe(false);
  });

  it("shows its own address again when the Back button opened the frame at one that has run out", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const { body } = await publish(device, { "index.html": "<p>x</p>" }, { title: "Plain" });
    const { tab, frame } = await open(`/a/${body.id}#there`, owner, "/lease");
    const { went } = frame.contentWindow!;
    tab.message({ type: "artifact:ran-out" }, {}); // some other window
    expect(went).toEqual([]);
    // Once: if that address does not work either, the frame says so and stays.
    for (let k = 0; k < 3; k++) tab.message({ type: "artifact:ran-out" }, frame.contentWindow);
    expect(went).toEqual([`${ORIGIN}${frame.getAttribute("src")}#there`]);
  });

  it("knows its page by its address, also when the page has given itself another path", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const { body } = await publish(device, { "index.html": "<p>x</p>" }, { title: "App" });
    const { token } = await open(`/a/${body.id}`, owner, "/lease");
    const address = `${ORIGIN}/c/${token}/!artifact/nav.js`;
    const told: any[] = [];
    const parent = { postMessage: (data: any) => told.push(data) };
    const tab = openTab("<html><head></head><body></body></html>", `${ORIGIN}/overview`, async () => new Response(), { parent });
    tab.run(`document.currentScript = { src: ${JSON.stringify(address)} }; document.readyState = "complete";`);
    tab.run(await (await SELF.fetch(address)).text());
    expect(told).toEqual([{ type: "artifact:ready", token }]);
    // Asked by the viewer, after the comments changed, it says so once more; asked by another window, it does not.
    tab.message({ type: "artifact:ready?" }, {});
    expect(told.length).toBe(1);
    tab.message({ type: "artifact:ready?" }, parent);
    expect(told).toEqual([{ type: "artifact:ready", token }, { type: "artifact:ready", token }]);
  });

  it("saves the text of its own editor only", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const md = await publish(device, { "index.md": "Before\n" }, { title: "Words", entry: "index.md" });
    const html = await publish(device, { "index.html": "<p>Before</p>" }, { title: "Source" });
    for (const [id, asked, answer, key] of [
      [md.body.id, "artifact:get", (text: string) => ({ type: "artifact:markdown", markdown: text }), "markdown"],
      [html.body.id, "artifact:get-files", (text: string) => ({ type: "artifact:files", files: { "index.html": text } }), "files"],
    ] as const) {
      const { tab, frame, token, sent } = await open(`/a/${id}/edit`, owner, "/edit");
      const stranger = line(tab, frame, "another-token"), told = stranger.listen();
      const editor = line(tab, frame, token);
      editor.onmessage = ({ data }) => { if (data.type === asked) editor.postMessage(answer("From the editor")); };
      tab.get("save").fire("click");
      tab.message(answer("From another page"), frame.contentWindow);
      stranger.postMessage(answer("From another page"));
      await tab.tick(1000);
      expect(told).toEqual([]);
      expect(sent.map((s) => JSON.stringify(s[key]))).toEqual([expect.stringContaining("From the editor")]);
      // The title goes along when the person changed it, not as the page was called when they opened it.
      expect(sent[0]).not.toHaveProperty("title");
      tab.get("title").value = "Renamed";
      tab.get("save").fire("click");
      await tab.tick(1000);
      expect(sent[1]).toMatchObject({ title: "Renamed" });
    }
  });

  it("gives back the text as it came when nobody changed it, though the editor writes Markdown its own way", async () => {
    let ed: any;
    class Editor {
      text = "";
      constructor(o: { initialValue: string }) {
        ed = this;
        this.setMarkdown(o.initialValue);
      }
      setMarkdown(text: string) { this.text = text.replace(/\n$/, "").replaceAll("* ", "- "); }
      getMarkdown() { return this.text; }
      isWysiwygMode() { return false; }
    }
    const told: { data: any; ports: Port[] }[] = [];
    const tab = openTab(editorHtml("index.md"), `${ORIGIN}/c/the-token/!artifact/editor.html`, async () => new Response("* one\n* two\n"), {
      parent: { postMessage: (data: any, _to: string, ports: Port[] = []) => told.push({ data, ports }) },
      matchMedia: () => ({ matches: false }),
      library: Promise.resolve({ default: Editor }),
    });
    await tab.run(`return (async () => { ${EDITOR_JS.replace(/import\("[^"]+"\)/, "library")} })()`);
    const port = told.find((m) => m.data.type === "artifact:line")!.ports[0]!, heard = port.listen();
    const text = () => (port.postMessage({ type: "artifact:get" }), heard.at(-1).markdown);
    expect(text()).toBe("* one\n* two\n");
    ed.text = "- one\n- two\n- three";
    expect(text()).toBe("- one\n- two\n- three\n");
    // The same for a merge that is put in for the person to look through.
    port.postMessage({ type: "artifact:set", markdown: "* one\n* merged", mode: "markdown" });
    expect(text()).toBe("* one\n* merged");
  });

  it("starts a frame whose text is saved at the page's own address, also on the way back to it", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const md = await publish(device, { "index.md": "{{field}}\n" }, { title: "Form", entry: "index.md" });
    const html = await publish(device, { "index.html": "<p>x</p>" }, { title: "Plain" });
    const read = async (path: string) => (await browserGet(path, owner.cookie)).text();
    const nameOf = (page: string) => openTab(page, ORIGIN, async () => new Response("{}")).root.querySelector("iframe")!.getAttribute("name");
    /** What a page's scripts tell its frame to show when the browser opens the page this way. */
    const told = (page: string, way: string, hash = "", userAgent = "") => {
      const tab = openTab(page, `${ORIGIN}/${hash}`, async () => new Response("{}"), { performance: { getEntriesByType: () => [{ type: way }] }, navigator: { userAgent } });
      const frame = tab.root.querySelector("iframe") as El & { src?: string };
      return frame.src?.replace(frame.getAttribute("src")!, "its address");
    };
    for (const path of [`/a/${md.body.id}`, `/a/${md.body.id}/edit`, `/a/${html.body.id}/edit`]) {
      const page = await read(path);
      expect(nameOf(page), path).toMatch(/^[0-9a-z]{16}$/);
      expect(nameOf(await read(path)), path).not.toBe(nameOf(page));
      expect(told(page, "navigate"), path).toBeUndefined(); // it is on its way there already
      expect(told(page, "back_forward"), path).toBe("its address");
      expect(told(page, "reload"), path).toBe("its address");
      expect(told(page, "navigate", "#there"), path).toBe("its address#there");
    }
    // Where nothing is saved, the browser may put the reader back at the place they were. After a
    // reload they see the page as it is now, which Firefox has to be told.
    const plain = await read(`/a/${html.body.id}`), firefox = "Gecko/20100101 Firefox/145.0";
    expect(nameOf(plain)).toBeNull();
    expect(told(plain, "back_forward", "", firefox)).toBeUndefined();
    expect(told(plain, "reload", "", firefox)).toBe("its address");
    expect(told(plain, "reload")).toBeUndefined();
    // So it is with a Markdown page that this reader cannot fill in, and with an old version of one.
    const reader = await sessionCookie("viewer");
    await publish(device, { "index.md": "{{field: x}}\n" }, { id: md.body.id, title: "Form", entry: "index.md", base_version: 1 });
    for (const page of [await (await browserGet(`/a/${md.body.id}`, reader.cookie)).text(), await read(`/a/${md.body.id}/v/1`)]) {
      expect(nameOf(page)).toBeNull();
      expect(told(page, "back_forward", "", firefox)).toBeUndefined();
    }
  });

  it("opens the links of the editor's preview in a tab, but not those to a section of the text itself", async () => {
    class Editor {
      getMarkdown() { return ""; }
      isWysiwygMode() { return false; }
    }
    const tab = openTab(editorHtml("index.md"), `${ORIGIN}/c/the-token/!artifact/editor.html`, async () => new Response("x\n"), {
      parent: { postMessage() {} }, matchMedia: () => ({ matches: false }), library: Promise.resolve({ default: Editor }),
    });
    await tab.run(`return (async () => { ${EDITOR_JS.replace(/import\("[^"]+"\)/, "library")} })()`);
    const shown = parse('<div class="toastui-editor-md-preview"><a href="#details">Details</a><a href="files/plan.csv">Plan</a><a href="https://example.com/">Site</a></div>');
    tab.get("ed").append(...shown.childNodes);
    const done = tab.get("ed").querySelectorAll("a").map((a) => {
      let stopped = false;
      a.fire("click", { preventDefault: () => { stopped = true; } });
      return stopped ? "nothing" : (a as El & { target?: string }).target;
    });
    expect(done).toEqual(["nothing", "_blank", "_blank"]);
  });
});
