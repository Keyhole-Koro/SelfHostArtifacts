/** Pictures in diagrams, such as a screenshot with marks on it: files of the page, or what an issue has among its own. */
import { beforeAll, describe, it } from "@codesk/testing";
import type { Locator } from "playwright";
import { expect, inside, mayLog, open, PHONE } from "./browser.ts";
import { problems } from "./checks.ts";
import { block, code, diagram, says, seen, sizes } from "./diagram.ts";
import { issue, kept, type Person, person, picture, published, shared } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
  await issue("Begin"); // From now on Harbor has issues, which can have pictures.
});

const RED: [number, number, number] = [200, 30, 40];
const SHOT = picture(400, 200, RED);

const sketch = (shot: string) =>
  block(
    "sketch",
    `![The berths](${shot})`,
    "  @100,100 Press here",
    "  @50%,50%,100,50 This part",
    "  @390,5 The corner",
  );
const drawing = (shot: string) =>
  block(
    "svg",
    '<svg viewBox="0 0 400 200">',
    "  <title>The berths</title>",
    `  <image href="${shot}" width="400" height="200"/>`,
    '  <circle cx="100" cy="100" r="20" fill="none" stroke="var(--negative)"/>',
    "</svg>",
  );

/** The colour that one sees in a diagram, so far from its left and from its top. */
const colourAt = (diagram: Locator, x: number, y: number) =>
  diagram.evaluate(
    (one, [x, y]) => {
      const { naturalWidth, naturalHeight } = one as HTMLImageElement;
      const canvas = Object.assign(document.createElement("canvas"), { width: naturalWidth, height: naturalHeight });
      const context = canvas.getContext("2d")!;
      context.drawImage(one as HTMLImageElement, 0, 0);
      return [...context.getImageData(x!, y!, 1, 1).data].slice(0, 3);
    },
    [x, y],
  );

describe("a picture in a diagram", () => {
  const berths = (where: Parameters<typeof diagram>[0]) => diagram(where, "The berths");

  it("is a file of the page, or a picture that the issue has, and what draws the diagram never has it", async () => {
    const address = await kept(SHOT);
    const page = await open("/search", mika);
    const asked: string[] = [];
    page.on("request", (request) => /shot\.png|issues\/files/.test(request.url()) && asked.push(request.frame().url()));
    for (const written of [sketch, drawing])
      for (const [to, where] of [
        [await published("Berths", written("shot.png"), { files: { "shot.png": SHOT } }), inside(page, "Berths")],
        [`/issues/${await issue("Berths", { body: written(address) })}`, page],
      ] as const) {
        await page.goto(to);
        await expect(berths(where)).toBeVisible();
        await expect.poll(() => colourAt(berths(where), 30, 150)).toEqual(RED);
        await page.emulateMedia({ colorScheme: "dark" });
        await expect.poll(() => colourAt(berths(where), 30, 150)).toEqual(RED);
        await page.emulateMedia({ colorScheme: "light" });
      }
    expect(asked).toHaveLength(4);
    expect(asked.filter((frame) => frame.includes("!diagrams"))).toEqual([]);
  });

  it("has a mark at each place that the text names, and the words for it below", async () => {
    const page = await open(await published("Berths", sketch("shot.png"), { files: { "shot.png": SHOT } }), mika);
    await expect(berths(inside(page, "Berths"))).toBeVisible();
    const drawn = await seen(berths(inside(page, "Berths")));
    const [, x, y, width, height] = /<image[^>]* x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/
      .exec(drawn)!
      .map(Number);
    /** Where the number of a mark stands on the picture, and beside its words. */
    const [first, second, third, ...below] = [...drawn.matchAll(/<text x="([\d.]+)" y="(\d+)"[^>]*>(\d)</g)].map(
      ([, left, top, number]) => ({ number, left: Number(left) - x!, top: Number(top) - y! }),
    );
    // It stands above its place and to the right, or where there is room for it.
    expect(first).toEqual({ number: "1", left: expect.closeTo(109, -1), top: expect.closeTo(92, -1) });
    expect(second).toEqual({ number: "2", left: expect.closeTo(209, -1), top: expect.closeTo(92, -1) });
    expect(third).toEqual({ number: "3", left: expect.closeTo(373, -1), top: expect.closeTo(23, -1) });
    expect([width, height]).toEqual([402, 202]); // with its edge
    expect(below.map(({ number }) => number)).toEqual(["1", "2", "3"]);
    for (const { top } of below) expect(top).toBeGreaterThan(height!);
    expect(await berths(inside(page, "Berths")).getAttribute("alt")).toMatch(/Press here, This part, The corner$/);
  });

  it("fits a phone, where pictures that stood side by side go below each other", async () => {
    const page = await open("/search", mika, PHONE);
    const flow = block("sketch", "row", "  ![The berths](shot.png)", "  -> Press", "  ![The boats](shot.png)");
    const address = await published("Berths", flow, { files: { "shot.png": SHOT } });
    await page.goto(address);
    await expect(berths(inside(page, "Berths"))).toBeVisible();
    expect(await sizes(berths(inside(page, "Berths")))).toMatchObject({ scale: 1, isCut: false });
    const places = async () =>
      [...(await seen(berths(inside(page, "Berths")))).matchAll(/<image[^>]* y="(\d+)"/g)].map(([, y]) => Number(y));
    const [first, second] = await places();
    expect(second).toBeGreaterThan(first! + 100);
    expect(await problems(page, { byFinger: true })).toEqual([]);
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width: height, height: width });
    await expect.poll(async () => new Set(await places()).size).toBe(1);
  });

  it("that is not there leaves the code, with a line that names it", async () => {
    mayLog(/Failed to load resource/);
    const gone = `/issues/files/${"0".repeat(64)}.png`;
    const page = await open("/search", mika);
    for (const written of [sketch, drawing])
      for (const [to, where, name] of [
        [await published("Berths", written("none.png")), inside(page, "Berths"), "none.png"],
        [`/issues/${await issue("Berths", { body: written(gone) })}`, page, gone],
      ] as const) {
        await page.goto(to);
        const line = written === sketch ? 1 : 3;
        await expect
          .poll(() => says(code(where, /The berths/)))
          .toBe(`"No diagram can be drawn from this. Line ${line}: There is no picture ${name}."`);
      }
  });

  it("that stands elsewhere is not asked for: a sketch has a place for it", async () => {
    const page = await open("/search", mika);
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    const elsewhere = "https://example.com/boat.png";
    for (const [to, where] of [
      [await published("Berths", sketch(elsewhere) + drawing(elsewhere)), inside(page, "Berths")],
      [`/issues/${await issue("Berths", { body: sketch(elsewhere) + drawing(elsewhere) })}`, page],
    ] as const) {
      await page.goto(to);
      await expect(berths(where)).toHaveCount(2);
    }
    expect(asked.filter((url) => url.includes("example.com"))).toEqual([]);
  });

  it("is there behind a public link", async () => {
    const files = { "shot.png": SHOT };
    const address = await published("Berths", sketch("shot.png"), { files, project: "Harbor" });
    const where = inside(await open(await shared(address, mika)), "Berths");
    await expect(berths(where)).toBeVisible();
    await expect.poll(() => colourAt(berths(where), 30, 150)).toEqual(RED);
  });
});
