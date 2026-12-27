import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { openTab, type El, type Tab } from "./browser.ts";
import { ORIGIN, browserGet, browserPost, createDevice, publish, sessionCookie, tokenOf } from "./helpers.ts";

type Who = { cookie: string; csrf: string; userId: string };

/**
 * Opens a page in a window of this width. Up to 640px the styles lay the list and the comments over the page
 * ("position: fixed"), and that is what the page's script asks the browser. kept: what the browser remembers of the
 * list ("artifact.side"); went: the addresses the script gave the address bar. room: how wide the page itself is laid
 * out, from the first time the script measures; served: the page as the site sends it, changed.
 */
async function open(path: string, who: Who, width: number, kept: string | null = null, room?: number, served = (html: string) => html): Promise<{ tab: Tab; html: string; saved: string[]; went: string[] }> {
  const html = served(await (await browserGet(path, who.cookie)).text());
  const saved: string[] = [], went: string[] = [];
  const tab = openTab(html, `${ORIGIN}${path}`, async (url, init) => SELF.fetch(new URL(url, `${ORIGIN}${path}`).href, { method: init?.method, body: init?.body, headers: { ...(init?.headers as Record<string, string>), cookie: who.cookie, origin: ORIGIN } }), {
    innerWidth: width,
    getComputedStyle: (el: El) => {
      // The script asks this of the list before it measures the page: the page is laid out by then.
      let root = el;
      while (root.parentElement) root = root.parentElement;
      if (room !== undefined) Object.assign(root.querySelector('[id="frame-area"]')!, { clientWidth: room });
      return { position: width <= 640 && ["side", "comments"].includes(el.getAttribute("id") ?? "") ? "fixed" : "static" };
    },
    localStorage: { getItem: () => kept, setItem: (_: string, value: string) => saved.push(value) },
    history: { state: null, replaceState: (_: unknown, __: string, url: URL) => went.push(String(url).slice(ORIGIN.length)) },
  });
  return { tab, html, saved, went };
}

/** Which of the two are open, and what their buttons say of it. */
const shown = (tab: Tab) => {
  const body = tab.root.querySelector("body")!;
  const open = { list: body.classList.contains("with-side"), comments: body.classList.contains("with-comments") };
  expect([tab.get("side-toggle").getAttribute("aria-expanded"), tab.get("comments-toggle").getAttribute("aria-expanded")]).toEqual([String(open.list), String(open.comments)]);
  return open;
};
const press = (el: El) => el.fire("click");

describe("the list and the comments of a page", () => {
  it("lie over the page of a narrow screen, one at a time, and a press beside them puts them away with what was typed kept", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const { body } = await publish(device, { "index.html": "<p>The ring holds thirty-two slots.</p>" }, { title: "On a phone" });
    await browserPost(`/a/${body.id}/comments`, owner.cookie, { csrf: owner.csrf, body: "Is it 32?", quote: "thirty-two slots" });
    // The list was left open on a wide screen: the page of a narrow one does not open covered by it.
    const { tab, html, saved, went } = await open(`/a/${body.id}`, owner, 390, "1");
    const title = tab.root.querySelector(".bar .title")!, box = tab.get("c-body");
    // What the script goes by is in the styles: up to 640px both are fixed, with a sheet under them over the page.
    expect(html).toMatch(/@media \(max-width: 640px\) \{[^@]*\n {2}\.side \{ position: fixed;[^@]*\n {2}\.comments \{ position: fixed;[^@]*\.scrim \{ display: block; position: fixed;/);
    expect(shown(tab)).toEqual({ list: false, comments: false });

    press(tab.get("comments-toggle"));
    expect(shown(tab)).toEqual({ list: false, comments: true });
    // A press inside them, a comment being written: they stay.
    box.focus();
    box.value = "Half a thought";
    for (const inside of [tab.get("comments").querySelector("h2")!, tab.get("comments").querySelector("article .c-body")!, tab.get("comments").querySelector("article summary")!, box]) press(inside);
    expect(shown(tab).comments).toBe(true);
    // A press on the page beside them (the sheet takes it): they close, the box gives up the keys, the words stay.
    press(tab.get("scrim"));
    expect(shown(tab)).toEqual({ list: false, comments: false });
    expect(tab.run("return document.activeElement")).toBe(tab.root.querySelector("body"));
    press(tab.get("comments-toggle"));
    expect([shown(tab).comments, box.value]).toEqual([true, "Half a thought"]);
    // A press on the bar closes them too; their own button closes them once, not twice.
    press(title);
    expect(shown(tab).comments).toBe(false);
    press(tab.get("comments-toggle"));
    press(tab.get("comments-toggle"));
    expect(shown(tab).comments).toBe(false);

    // One at a time: the one opened last stays. A menu of the bar puts both away.
    press(tab.get("comments-toggle"));
    press(tab.get("side-toggle"));
    expect(shown(tab)).toEqual({ list: true, comments: false });
    press(tab.get("comments-toggle"));
    expect(shown(tab)).toEqual({ list: false, comments: true });
    press(tab.root.querySelector(".bar details.hist summary")!);
    expect(shown(tab)).toEqual({ list: false, comments: false });
    press(tab.get("side-toggle"));
    press(tab.get("scrim"));
    expect(shown(tab)).toEqual({ list: false, comments: false });
    // A list over the page is not what the browser remembers.
    expect(saved).toEqual([]);

    // Escape: an open menu takes it first (ui.js closes that); then the comments close and the keys go to their button.
    press(tab.get("comments-toggle"));
    box.focus();
    const menu = tab.root.querySelector(".bar details.more")!;
    menu.setAttribute("open", "");
    expect([tab.key("Escape"), shown(tab).comments]).toEqual([false, true]);
    delete menu.attrs["open"];
    expect([tab.key("Escape"), shown(tab).comments]).toEqual([true, false]);
    expect(tab.run("return document.activeElement")).toBe(tab.get("comments-toggle"));
    expect(box.value).toBe("Half a thought");
    press(tab.get("side-toggle"));
    expect([tab.key("Escape"), shown(tab).list]).toEqual([true, false]);
    expect(tab.key("Escape")).toBe(false);
    expect(went).toEqual([]);

    // An address that opens the comments: closed, they stay closed when the page is opened again.
    const asked = await open(`/a/${body.id}?comments=1`, owner, 390);
    expect(shown(asked.tab).comments).toBe(true);
    press(asked.tab.get("scrim"));
    expect(shown(asked.tab).comments).toBe(false);
    expect(asked.went).toEqual([`/a/${body.id}`]);
  });

  it("stand beside the page of a wide screen, where a press on the page or the bar closes neither", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const { body } = await publish(device, { "index.html": "<p>The ring holds thirty-two slots.</p>" }, { title: "On a desk" });
    const { tab, saved } = await open(`/a/${body.id}`, owner, 1200);
    const title = tab.root.querySelector(".bar .title")!;
    expect(shown(tab)).toEqual({ list: true, comments: false });
    press(tab.get("comments-toggle"));
    // A passage is selected in the page with the comments open; the sheet is not shown here, and does nothing.
    press(title);
    press(tab.get("scrim"));
    expect(shown(tab)).toEqual({ list: true, comments: true });
    // Escape closes the comments when the keys are theirs or nobody's; the list is a column that stays, and is remembered.
    expect([tab.key("Escape"), shown(tab)]).toEqual([true, { list: true, comments: false }]);
    expect(tab.key("Escape")).toBe(false);
    press(tab.get("side-toggle"));
    press(tab.get("side-toggle"));
    expect(saved).toEqual(["0", "1"]);
    press(tab.get("comments-toggle"));
    tab.get("side-toggle").focus();
    expect([tab.key("Escape"), shown(tab).comments]).toEqual([false, true]);

    // A screen that is not wide: both beside the page leave it too little room, so the one opened last stays.
    const area = Object.assign(tab.get("frame-area"), { clientWidth: 158 });
    press(tab.get("side-toggle"));
    press(tab.get("side-toggle"));
    expect(shown(tab)).toEqual({ list: true, comments: false });
    press(tab.get("comments-toggle"));
    expect(shown(tab)).toEqual({ list: false, comments: true });
    // The list was not closed by its reader: it is still remembered as open.
    expect(saved.at(-1)).toBe("1");
    // The screen is turned while both are open: the list makes room.
    area.clientWidth = 518;
    press(tab.get("side-toggle"));
    expect(shown(tab)).toEqual({ list: true, comments: true });
    area.clientWidth = 158;
    tab.fire("resize");
    expect(shown(tab)).toEqual({ list: false, comments: true });
  });

  it("opens with the comments its address asks for, and without the list where both leave the page no room", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const { body } = await publish(device, { "index.html": "<p>The ring holds thirty-two slots.</p>" }, { title: "Opened by a link" });
    const path = `/a/${body.id}?comments=1`;
    // A tablet held upright: the list is remembered as open, and with the comments the page would keep 158px.
    const upright = await open(path, owner, 820, "1", 158);
    expect(shown(upright.tab)).toEqual({ list: false, comments: true });
    // The list was not closed by its reader: nothing is remembered anew. The script ran to its end: the buttons work.
    expect(upright.saved).toEqual([]);
    press(upright.tab.get("comments-toggle"));
    press(upright.tab.get("side-toggle"));
    expect(shown(upright.tab)).toEqual({ list: true, comments: false });
    expect(upright.saved).toEqual(["1"]);
    // With room for both, both are open.
    expect(shown((await open(path, owner, 1200, "1", 518)).tab)).toEqual({ list: true, comments: true });
    // The site sends no page with the comments open already (the script opens them). Were it to, the script still
    // runs to its end, and the comments stay: what opens and closes them is made further down in it than the list's part.
    expect(upright.html).toContain("<body>");
    const sent = await open(path, owner, 820, "1", 158, (html) => html.replace("<body>", '<body class="with-comments">'));
    expect(shown(sent.tab)).toEqual({ list: false, comments: true });
  });

  it("is told of a passage that a finger selected in the page, which ends in no mouse button let go", async () => {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    const { body } = await publish(device, { "index.html": "<p>The ring holds thirty-two slots.</p>" }, { title: "Selected" });
    const viewer = await open(`/a/${body.id}`, owner, 390);
    const address = `${ORIGIN}/c/${tokenOf(viewer.tab.root.querySelector("iframe")!.getAttribute("src")!)}/!artifact/nav.js`;
    const told: any[] = [];
    let picked = "";
    const page = openTab("<html><head></head><body></body></html>", `${ORIGIN}/overview`, async () => new Response(), { parent: { postMessage: (data: any) => told.push(data) }, getSelection: () => picked });
    page.run(`document.currentScript = { src: ${JSON.stringify(address)} }; document.readyState = "complete";`);
    page.run(await (await SELF.fetch(address)).text());
    const selections = () => told.filter((m) => m.type === "artifact:selection").map((m) => m.text);
    // The handles are moved: the passage is told once, a moment after it last changed.
    picked = "thirty";
    page.fire("selectionchange");
    await page.tick(200);
    picked = "thirty-two  slots";
    page.fire("selectionchange");
    await page.tick(200);
    expect(selections()).toEqual([]);
    await page.tick(100);
    expect(selections()).toEqual(["thirty-two slots"]);
    // The viewer offers its button for it, and takes it back when nothing is selected.
    const frame = viewer.tab.root.querySelector("iframe")!;
    viewer.tab.message({ type: "artifact:selection", text: selections()[0] }, frame.contentWindow);
    expect(viewer.tab.get("sel-btn").hidden).toBe(false);
    picked = "";
    page.fire("selectionchange");
    await page.tick(300);
    expect(selections()).toEqual(["thirty-two slots", ""]);
    viewer.tab.message({ type: "artifact:selection", text: "" }, frame.contentWindow);
    expect(viewer.tab.get("sel-btn").hidden).toBe(true);
  });
});
