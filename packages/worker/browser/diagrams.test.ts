/**
 * Diagrams in Markdown: a block of code in Mermaid, in Vega-Lite, in SVG or in our own signs for a sketch is shown as what
 * it describes, on pages and on our own screens.
 */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Page } from "playwright";
import { DAY, NIGHT } from "../src/render/diagrams/colours.ts";
import { MERMAID } from "../src/render/diagrams/mermaid.ts";
import { VEGA, VEGA_LITE } from "../src/render/diagrams/vega.ts";
import { signedJson } from "../test/support/helpers.ts";
import { comeBack, DESK, expect, inside, mayLog, open, PHONE } from "./browser.ts";
import { problems } from "./checks.ts";
import { block, code, diagram, says, seen, sizes, type Where } from "./diagram.ts";
import { textOf } from "./page.ts";
import { centre, follow, press } from "./project.ts";
import { agent, changed, issue, type Person, person, published, shared, stored } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

const mermaid = (...lines: string[]) => block("mermaid", ...lines);
const ORDER = mermaid("flowchart LR", "  cart[Cart] --> mail[Mail]");
const BROKEN = mermaid("flowchart LR", "  cart --> mail", "  mail[Mail (sent)] --> done");
/** So many in a row, of whom each says something to the next one. */
const row = (...names: string[]) =>
  mermaid("sequenceDiagram", ...names.slice(1).map((next, i) => `  ${names[i]}->>${next}: Step ${i + 1}`));
/** A phone has no room for it. */
const LONG = row("a", "b", "c", "d", "e", "f");
/** All that a diagram can ask for besides being drawn. */
const HOSTILE = mermaid(
  '%%{init: {"securityLevel": "loose", "theme": "forest", "themeCSS": "* { fill: url(https://example.com/css) }"}}%%',
  "flowchart LR",
  `  cart["<img src=x onerror='open(1)'><script>open(2)</script>Cart"] --> mail[Mail]`,
  '  click cart "javascript:open(3)"',
  '  click mail href "https://example.com/link" _top',
);
/** A line for what was sold, by day. */
const sales = (
  data: object = {
    values: [
      { day: "2026-07-01", sum: 40 },
      { day: "2026-08-01", sum: 90 },
    ],
  },
) => {
  const [x, y] = [
    { field: "day", type: "temporal" },
    { field: "sum", type: "quantitative", title: "Sold" },
  ];
  return block(
    "vega-lite",
    JSON.stringify({ title: "August sold most", data, mark: "line", encoding: { x, y } }, null, 2),
  );
};
const drawing = (...lines: string[]) => block("svg", '<svg viewBox="0 0 200 120">', ...lines, "</svg>");
const HARBOR = drawing(
  "  <title>The harbor</title>",
  '  <rect x="10" y="40" width="180" height="70" rx="8" fill="var(--soft-1)" stroke="currentColor"/>',
  '  <text x="20" y="80">Boats & crew</text>',
);

const BOOKING = block(
  "sketch",
  "row",
  "  screen List",
  "    # Bookings ... [+ Add]",
  "    box Table by the window ... {green:Confirmed}",
  "  -> Press",
  "  screen Booking",
  "    Name [Mika____]",
  "    ... [[Save]]",
);

const order = (where: Where) => diagram(where, "Cart, Mail");
/** A colour as the browser says it. */
const inRgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;

const LIBRARIES = [MERMAID, VEGA, VEGA_LITE].map(({ url }) => url);
/** Who asks for the libraries from now on: the address of each frame. */
function loads(page: Page, urls = LIBRARIES): string[] {
  const from: string[] = [];
  page.on("request", (request) => urls.includes(request.url()) && from.push(request.frame().url()));
  return from;
}

/** An agent comments on a page, or on a passage of it. */
async function comment(address: string, body: string, quote?: string): Promise<void> {
  const path = `/api/v1/artifacts/${address.slice("/a/".length)}/comments`;
  const answer = await signedJson(await agent(), "POST", path, { body, ...(quote && { quote }) });
  if (!answer.ok) throw new Error(await answer.text());
}

describe("a diagram", () => {
  it("is drawn on a page in the place of its code, with a library that comes only for that", async () => {
    const page = await open("/search", mika);
    const asked = loads(page);
    await page.goto(await published("Plain", "# Plain\n\n```ts\nconst order = 1;\n```"));
    await expect(inside(page, "Plain").getByText("const order")).toBeVisible();
    expect(asked).toEqual([]);
    const named = mermaid("flowchart LR", "  accTitle: From the cart to the shop", "  cart[Cart] --> mail[Mail]");
    const text = `# Order\n\n${ORDER}\nThe **end**.\n\n${LONG}\n${named.replace("mermaid", "Mermaid")}`;
    await page.goto(await published("Order", text));
    await expect(order(inside(page, "Order"))).toBeVisible();
    await expect(diagram(inside(page, "Order"), "a, b, c, d, e, f, Step 1")).toBeVisible();
    await expect(diagram(inside(page, "Order"), "From the cart to the shop")).toBeVisible();
    await expect(code(inside(page, "Order"))).toHaveCount(0);
    expect(asked).toHaveLength(1);
  });

  it("is drawn wherever our own screens show Markdown, which load nothing from elsewhere", async () => {
    const next = await issue("Pay", { body: LONG });
    const key = await issue("Order", { body: `${ORDER}\nThen ${next}.`, decision: `Like this?\n\n${LONG}` });
    const lines = mermaid("flowchart LR", "  cart[Cart<br>of the shop] --> mail[Mail]");
    await signedJson(await agent(), "POST", `/api/v1/issues/${key}/comments`, { body: `Or so:\n\n${lines}` });
    const page = await open("/search", mika);
    const asked = loads(page);
    await page.goto(`/issues/${key}`);
    await expect(order(page)).toBeVisible();
    await expect(diagram(page, "a, b, c")).toBeVisible();
    await expect(diagram(page, "Cart of the shop, Mail")).toBeVisible();
    await follow(centre(page), new RegExp(next));
    await expect(page).toHaveURL(new RegExp(next));
    await expect(diagram(page, "a, b, c")).toBeVisible();
    await page.goBack();
    await expect(order(page)).toBeVisible();
    // One frame has drawn them all, and what it has loaded is not in the window of the reader.
    expect(asked).toEqual([expect.stringMatching(/\/c\/!diagrams\/frame\.html$/)]);
    expect(await page.evaluate(() => "mermaid" in window)).toBe(false);

    const boat = await published("Boat", "The boat is red.", { project: "Harbor" });
    await comment(boat, ORDER);
    await page.goto(`${boat}?comments=1`);
    await expect(order(page)).toBeVisible();
  });

  it("is there in the preview of a comment, and in the comment when it is sent", async () => {
    const page = await open(`/issues/${await issue("Order")}`, mika);
    const words = page.getByRole("textbox", { name: "Comment" });
    await words.fill(ORDER);
    await press(page, "Preview");
    await expect(order(page)).toBeVisible();
    await press(page, "Comment");
    await expect(order(page.getByRole("article"))).toBeVisible();
    await expect(words).toHaveValue("");
  });

  it("is drawn anew only when it is another one", async () => {
    const key = await issue("Order", { body: ORDER });
    const page = await open(`/issues/${key}`, mika);
    await order(page).evaluate((picture) => (picture.id = "first"));
    await changed(key, { body: `Now with words.\n\n${ORDER}` });
    await comeBack(page);
    await expect(page.getByText("Now with words.")).toBeVisible();
    await expect(order(page)).toHaveCount(1);
    await changed(key, { body: `Now with words.\n\n${ORDER.replace("Mail]", "Phone]")}` });
    await comeBack(page);
    await expect(diagram(page, "Cart, Phone")).toBeVisible();
    await expect(order(page)).toHaveCount(0);
  });

  it("can do nothing but be looked at, whatever its text asks for", async () => {
    const key = await issue("Order", { body: HOSTILE });
    const page = await open("/search", mika);
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    for (const [address, where] of [
      [`/issues/${key}`, page],
      [await published("Order", HOSTILE), inside(page, "Order")],
    ] as const) {
      await page.goto(address);
      const picture = where.getByRole("img", { name: /Cart, Mail$/ });
      const { width, height } = (await picture.boundingBox())!;
      for (const x of [0.2, 0.8]) await picture.click({ position: { x: x * width, y: height / 2 } });
      await expect(page).toHaveURL(address);
      const drawn = await picture.evaluate((one) => decodeURIComponent((one as HTMLImageElement).src));
      expect(drawn).toContain(DAY.fill); // The colours are the site's all the same.
      expect(drawn).not.toMatch(/<script|<img|javascript:|\/css/);
    }
    expect(page.context().pages()).toHaveLength(1);
    expect(asked.filter((url) => url.includes("example.com"))).toEqual([]);
  });

  it("leaves out signs that no picture can have, as there may be in what is copied from a terminal", async () => {
    const texts = [
      mermaid("flowchart LR", "  cart[Ca\u001brt] --> mail[Mail]"),
      sales().replace("August", "\\u001bAugust"),
      drawing('<text x="20" y="80">Bo\u001bats</text>'),
      block("sketch", "box Book\u001bing"),
    ];
    const page = await open(await published("Log", texts.join("\n")), mika);
    for (const name of ["Cart, Mail", "August sold most", "Boats", "Booking"])
      await expect.poll(() => sizes(diagram(inside(page, "Log"), name))).toMatchObject({ scale: 1 });
  });

  it("stays code with a line that says what is wrong", async () => {
    const key = await issue("Order", { body: BROKEN });
    const page = await open(`/issues/${key}`, mika);
    await expect.poll(() => says(code(page))).toMatch(/^"No diagram can be drawn from this\. Line 3: .+"$/);
    const japanese = await open(await published("Order", BROKEN), mika, { ...DESK, locale: "ja-JP" });
    await expect.poll(() => says(code(inside(japanese, "Order")))).toMatch(/^"このままでは図にできません。3行目：.+"$/);
  });

  it("stays code when the library does not come, which the next screen asks for once more", async () => {
    mayLog(/Failed to load resource/);
    const next = await issue("Pay", { body: LONG });
    const page = await open("/search", mika);
    await page.route(MERMAID.url, (route) => route.abort());
    for (const [address, where] of [
      [await published("Order", ORDER), inside(page, "Order")],
      [`/issues/${await issue("Order", { body: `${ORDER}\nThen ${next}.` })}`, page],
    ] as const) {
      const failed = page.waitForEvent("requestfailed", (request) => request.url() === MERMAID.url);
      await page.goto(address);
      await failed;
      await expect(code(where)).toBeVisible();
      await expect(order(where)).toHaveCount(0);
      expect(await says(code(where))).toBe("none"); // Nobody could mend that in the text.
    }
    await page.unroute(MERMAID.url);
    await follow(centre(page), new RegExp(next));
    await expect(diagram(page, "a, b, c")).toBeVisible();
  });

  it("has the colours of the night as soon as it is night", async () => {
    const page = await open(`/issues/${await issue("Order", { body: ORDER })}`, mika);
    const isAtNight = async (where: Where) => (await seen(order(where))).includes(NIGHT.ink);
    expect(await isAtNight(page)).toBe(false);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => isAtNight(page)).toBe(true);
    await page.goto(await published("Order", ORDER));
    expect(await isAtNight(inside(page, "Order"))).toBe(true);
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => isAtNight(inside(page, "Order"))).toBe(false);
  });

  it("can be read on a phone, where a wide one moves in its own box", async () => {
    const text = `${ORDER}\n${row("k", "l", "m", "n")}\n${LONG}\n${BROKEN}`;
    const page = await open(`/issues/${await issue("Order", { body: text })}`, mika, PHONE);
    for (const address of [undefined, await published("Order", text)]) {
      if (address) await page.goto(address);
      const where = address ? inside(page, "Order") : page;
      const sized = async (name: string) => {
        await expect(diagram(where, name)).toBeVisible();
        const { scale, isCut } = await sizes(diagram(where, name));
        return { scale, isCut };
      };
      // One that has room is not made larger, and one that nearly has it is seen as a whole.
      expect(await sized("Cart, Mail")).toEqual({ scale: 1, isCut: false });
      expect(await sized("k, l, m, n")).toEqual({ scale: expect.closeTo(0.75, 1), isCut: false });
      expect(await sized("a, b, c")).toEqual({ scale: expect.closeTo(11 / 14, 2), isCut: true });
      expect(await problems(page, { byFinger: true })).toEqual([]);
    }
  });

  it("comes later than the words, and those that somebody reads stay in sight", async () => {
    const lines = "A line of the plan.\n\n".repeat(20);
    const words = "In the evening the lantern is lit.";
    const plan = await published("Plan", `${LONG}\n${lines}\n## Evening\n\n${words}\n\n${lines}`, {
      project: "Harbor",
    });
    await comment(plan, "Who does that?", "the lantern is lit");
    for (const go of [
      (page: Page) => page.getByRole("link", { name: /Plan/ }).click(),
      (page: Page) => page.goto(`${plan}#evening`),
    ]) {
      const page = await open("/search?q=lantern", mika);
      let goOn = () => {};
      await page.route(MERMAID.url, async (route) => {
        await new Promise<void>((done) => (goOn = done));
        await route.fallback();
      });
      const asked = page.waitForRequest(MERMAID.url);
      await go(page);
      await asked;
      const lit = inside(page, "Plan").getByRole("button", { name: /the lantern is lit/ });
      await expect(lit).toBeInViewport();
      const { y } = (await lit.boundingBox())!;
      goOn();
      await expect(diagram(inside(page, "Plan"), "a, b, c")).toBeAttached();
      await expect(lit).toBeInViewport();
      expect((await lit.boundingBox())!.y).toBeCloseTo(y, -1);
    }
  });

  it("is its code in the editor, which leaves it as it was", async () => {
    const text = `# Order\n\n${ORDER}\nThe end.\n`;
    const address = await published("Order", text);
    const page = await open(`${address}/edit`, mika);
    await expect(textOf(page).getByText("flowchart LR")).toBeVisible();
    await textOf(page).getByText("The end.").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Or not.");
    await expect(textOf(page).getByText("flowchart LR")).toBeVisible();
    await press(page, "Save");
    await expect(order(inside(page, "Order"))).toBeVisible();
    expect(await stored(address)).toBe(text.replace("The end.", "The end. Or not."));
  });

  it("is drawn behind a public link, and in a page that has another one in it", async () => {
    const address = await published("Order", ORDER, { project: "Harbor" });
    await expect(order(inside(await open(await shared(address, mika)), "Order"))).toBeVisible();
    const both = await published("Both", `The order:\n\n{{include ${address}}}`, { project: "Harbor" });
    await expect(order(inside(await open(both, mika), "Both"))).toBeVisible();
  });
});

describe("a chart", () => {
  const chart = (where: Where) => diagram(where, "August sold most");

  it("is drawn from the data in its text, as wide as the text around it", async () => {
    const more = `${sales()}\nIn July it rained.\n`;
    const [address, key] = [await published("Sales", more), await issue("Sales", { body: more })];
    for (const screen of [DESK, PHONE]) {
      const page = await open("/search", mika, screen);
      const asked = loads(page);
      for (const [to, where] of [
        [address, inside(page, "Sales")],
        [`/issues/${key}`, page],
      ] as const) {
        await page.goto(to);
        await expect(chart(where)).toBeVisible();
        const { width, scale, room, isCut } = await sizes(chart(where));
        expect({ scale, isCut }).toEqual({ scale: 1, isCut: false });
        expect(Math.abs(room - width)).toBeLessThan(3);
        expect(await seen(chart(where))).toMatch(/>Jul \d+</);
        expect(await problems(page, { byFinger: screen === PHONE })).toEqual([]);
      }
      expect(asked).toHaveLength(4); // Each of the two brings the two that a chart needs, and no other.
    }
  });

  it("becomes as wide as its place when that changes, as on a phone that is turned", async () => {
    const page = await open("/search", mika, PHONE);
    for (const [address, where] of [
      [await published("Sales", sales()), inside(page, "Sales")],
      [`/issues/${await issue("Sales", { body: sales() })}`, page],
    ] as const) {
      await page.goto(address);
      await expect(chart(where)).toBeVisible();
      const { width, height } = page.viewportSize()!;
      const before = (await sizes(chart(where))).width;
      await page.setViewportSize({ width: height, height: width });
      await expect.poll(async () => (await sizes(chart(where))).width).toBeGreaterThan(before + 200);
      expect(await sizes(chart(where))).toMatchObject({ scale: 1, isCut: false });
      await page.setViewportSize({ width, height });
      await expect.poll(async () => (await sizes(chart(where))).width).toBe(before);
      await expect.poll(async () => (await sizes(chart(where))).scale).toBe(1);
    }
  });

  it("may have its data in a file of the page, and nothing from elsewhere", async () => {
    const csv = { "sales.csv": "day,sum\n2026-07-01,40\n2026-08-01,90\n2026-09-01,20\n" };
    const page = await open(await published("Sales", sales({ url: "sales.csv" }), { files: csv }), mika);
    await expect(chart(inside(page, "Sales"))).toBeVisible();
    expect(await seen(chart(inside(page, "Sales")))).toMatch(/>Aug \d+</); // which only the file knows of
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    const elsewhere = sales({ url: "https://example.com/sales.csv" });
    await page.goto(`/issues/${await issue("Sales", { body: elsewhere })}`);
    await expect.poll(() => says(code(page, /August sold most/))).toMatch(/There is no https:.+sales\.csv\."$/);
    expect(asked.filter((url) => url.includes("example.com"))).toEqual([]);
  });

  it("stays code when it is none, or while its library does not come, and others are drawn beside it", async () => {
    mayLog(/Failed to load resource|\blogger\b/); // which Vega-Lite asks of the library that is not there
    const wrong = sales().replace('"mark": "line",', '"mark": "line"');
    const next = await issue("Sales", { body: sales() });
    const page = await open(`/issues/${await issue("Order", { body: wrong })}`, mika);
    // (Safari does not say in which line.)
    await expect.poll(() => says(code(page, /August sold most/))).toMatch(/^"No diagram can be drawn from this.+"$/);
    await page.route(VEGA.url, (route) => route.abort());
    await page.goto(`/issues/${await issue("Order", { body: `${sales()}\n${ORDER}\nThen ${next}.` })}`);
    await expect(order(page)).toBeVisible();
    expect(await says(code(page, /August sold most/))).toBe("none");
    await page.unroute(VEGA.url);
    await follow(centre(page), new RegExp(next));
    await expect(chart(page)).toBeVisible();
  });
});

describe("a drawing", () => {
  const harbor = (where: Where) => diagram(where, "The harbor");

  it("is shown as it is drawn, in the colours of the site, by day and by night", async () => {
    const page = await open("/search", mika);
    const asked = loads(page);
    for (const [address, where] of [
      [await published("Harbor", HARBOR), inside(page, "Harbor")],
      [`/issues/${await issue("Harbor", { body: HARBOR })}`, page],
    ] as const) {
      await page.goto(address);
      await expect(harbor(where)).toBeVisible();
      expect(await sizes(harbor(where))).toMatchObject({ width: 200, scale: 1 });
      expect(await seen(harbor(where))).toContain(`--text: ${DAY.ink}`);
      await page.emulateMedia({ colorScheme: "dark" });
      await expect.poll(() => seen(harbor(where))).toContain(`--text: ${NIGHT.ink}`);
      await page.emulateMedia({ colorScheme: "light" });
    }
    expect(asked).toEqual([]);
  });

  it("can do nothing but be looked at, whatever is in it", async () => {
    const hostile = drawing(
      "  <title>The harbor</title><script>open(1)</script>",
      '  <a href="https://example.com/link" target="_top"><rect width="200" height="120" onclick="open(2)"/></a>',
      '  <image href="https://example.com/boat.png" width="20" height="20" onerror="open(3)"/>',
      '  <foreignObject width="90" height="90"><iframe src="https://example.com/frame"></iframe></foreignObject>',
      '  <style>@import url("https://example.com/css");</style>',
    );
    const page = await open("/search", mika);
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    for (const [address, where] of [
      [await published("Harbor", hostile), inside(page, "Harbor")],
      [`/issues/${await issue("Harbor", { body: hostile })}`, page],
    ] as const) {
      await page.goto(address);
      await harbor(where).click();
      await expect(page).toHaveURL(address);
    }
    expect(page.context().pages()).toHaveLength(1);
    expect(asked.filter((url) => url.includes("example.com"))).toEqual([]);
  });

  it("stays code when it is only a part of one, and says what is wrong with a whole one", async () => {
    const [part, whole] = ['<path d="M0 0h9"/>', "<svg><path d='M0 0h8'/></svg>"];
    const page = await open(
      `/issues/${await issue("Harbor", { body: block("svg", part) + block("svg", whole) })}`,
      mika,
    );
    await expect.poll(() => says(code(page, /M0 0h8/))).toMatch(/how large it is/);
    expect(await says(code(page, /M0 0h9/))).toBe("none");
  });
});

describe("a sketch", () => {
  const booking = (where: Where) => diagram(where, "List, Bookings + Add");
  /** From left to right and from top to bottom: where these words stand in the picture. */
  const placeOf = async (words: string, where: Where) => {
    const [, x, y] = new RegExp(`<text x="([\\d.]+)" y="(\\d+)"[^>]*>${words}<`).exec(await seen(booking(where)))!;
    return { x: Number(x), y: Number(y) };
  };

  it("is drawn without a library, in the colours of the site, by day and by night", async () => {
    const page = await open("/search", mika);
    const asked = loads(page);
    for (const [address, where] of [
      [await published("Booking", BOOKING), inside(page, "Booking")],
      [`/issues/${await issue("Booking", { body: BOOKING })}`, page],
    ] as const) {
      await page.goto(address);
      await expect(booking(where)).toBeVisible();
      expect(await sizes(booking(where))).toMatchObject({ scale: 1, isCut: false });
      const [day, night] = [DAY, NIGHT].map(({ paper }) => inRgb(paper)) as [string, string];
      expect(await seen(booking(where))).toContain(day);
      await page.emulateMedia({ colorScheme: "dark" });
      await expect.poll(() => seen(booking(where))).toContain(night);
      expect(await seen(booking(where))).not.toContain(day);
      await page.emulateMedia({ colorScheme: "light" });
    }
    expect(asked).toEqual([]);
  });

  it("has side by side what has room for that, and below each other what has none, as on a phone", async () => {
    const page = await open("/search", mika, PHONE);
    for (const [address, where] of [
      [await published("Booking", BOOKING), inside(page, "Booking")],
      [`/issues/${await issue("Booking", { body: BOOKING })}`, page],
    ] as const) {
      await page.goto(address);
      await expect(booking(where)).toBeVisible();
      const [list, press, name] = await Promise.all(["List", "Press", "Name"].map((words) => placeOf(words, where)));
      expect(press!.y).toBeGreaterThan(list!.y);
      expect(name!.y).toBeGreaterThan(press!.y);
      expect(await sizes(booking(where))).toMatchObject({ scale: 1, isCut: false });
      expect(await problems(page, { byFinger: true })).toEqual([]);
      const { width, height } = page.viewportSize()!;
      await page.setViewportSize({ width: height, height: width });
      await expect.poll(async () => (await placeOf("Booking", where)).y).toBe((await placeOf("List", where)).y);
      expect((await placeOf("Press", where)).x).toBeGreaterThan((await placeOf("List", where)).x);
      expect(await sizes(booking(where))).toMatchObject({ scale: 1, isCut: false });
      await page.setViewportSize({ width, height });
      await expect.poll(async () => (await placeOf("Booking", where)).y).toBeGreaterThan(press!.y);
    }
  });

  it("shows what is written in it as words, whatever that would be in a page", async () => {
    const words = '<img src=x onerror="open(1)"> & <b>Save</b>';
    const page = await open(`/issues/${await issue("Booking", { body: block("sketch", `box ${words}`) })}`, mika);
    await expect(diagram(page, words)).toBeVisible();
    expect(page.context().pages()).toHaveLength(1);
  });

  it("moves in its box where a table in it has no room", async () => {
    const cells = Array.from({ length: 9 }, (_, i) => `Column number ${i}`).join(" | ");
    const page = await open(
      `/issues/${await issue("Booking", { body: block("sketch", `| ${cells} |`) })}`,
      mika,
      PHONE,
    );
    await expect(diagram(page, "Column number 0, Column number 1")).toBeVisible();
    expect(await sizes(diagram(page, "Column number 0"))).toMatchObject({ isCut: true });
    expect(await problems(page, { byFinger: true })).toEqual([]);
  });

  it("stays code when there is nothing in it, or much too much", async () => {
    const [nothing, much] = [block("sketch", "row", "\t"), block("sketch", "much ".repeat(5000))];
    const page = await open(`/issues/${await issue("Booking", { body: nothing + much })}`, mika);
    await expect.poll(() => says(code(page, /much much/))).toMatch(/more than 20000 letters\."$/);
  });
});
