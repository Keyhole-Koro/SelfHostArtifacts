import { describe, expect, it } from "@artifact/testing";
import { SANDBOX_FLAGS } from "../src/render/content.ts";
import { PDF_JS, PDFJS_MODULES, PDFJS_VERSION } from "../src/render/pdf.ts";
import { PDF_LINK_CORE } from "../src/render/serve.ts";
import { PAPER_CORE, PAPER_JS } from "../src/ui/paper-client.ts";
import { PAPER_PIP_JS } from "../src/ui/paper-pip.generated.ts";
import {
  browserGet,
  browserPost,
  claimsOf,
  createDevice,
  frameSrcOf,
  ORIGIN,
  publish,
  ROOT,
  sessionCookie,
  tokenOf,
} from "./support/helpers.ts";
import { SELF } from "./support/runtime.ts";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface PaperBox extends Rect {
  bar: boolean;
  content: Rect | null;
}
interface Placement {
  boxes: Map<string, PaperBox>;
  dividers: (Rect & { parent: string; index: number; axis: string })[];
  labels: { id: string; title: string; y: number; h: number }[];
  gone: string[];
}
type Tree = Record<string, { children: string[]; weight?: number; contentWeight?: number; before?: boolean }>;
interface Core {
  pdfFileOf(value: unknown): string;
  pdfOfLink(url: URL, host: string, base: string): string;
  pdfPageOf(url: URL): number;
  pageOfPath(path: unknown): { page: string; version: number; hash: string } | null;
  itemFrom(value: unknown, base: string): Record<string, unknown> | null;
  layoutChoice(value: unknown): string;
  shares(total: number, weights: number[], min: number): number[];
  simpleLayout(tree: Tree, rootId: string, width: number, height: number, rootBar: boolean): Placement;
  axisOf(room: Rect, content: Rect, kids: Rect[]): string;
  clampBox(box: Rect, width: number, height: number): Rect;
  floatBoxNear(rect: Rect, width: number, height: number): Rect;
  savedPapers(value: unknown): { cw: number; kids: Record<string, unknown>[] } | null;
}
const core = new Function(
  `${PAPER_CORE}\n${PDF_LINK_CORE}\nreturn { pdfFileOf, pdfOfLink, pdfPageOf, pageOfPath, itemFrom, layoutChoice, shares, simpleLayout, axisOf, clampBox, floatBoxNear, savedPapers };`,
)() as Core;
interface PipEngine {
  add(id: string, parentId: string | null, beforeId: string | null, title: string): void;
  remove(id: string): void;
  move(id: string, parentId: string, beforeId: string | null): void;
  focus(id: string): void;
  reveal(id: string): void;
  title(id: string, title: string): void;
  layout(width: number, height: number, rootBar: boolean): Placement;
}
const pip = new Function(`${PAPER_PIP_JS}\nreturn globalThis.PaperPip;`)() as {
  createEngine(options?: { bar?: number }): PipEngine;
};

/** Every box inside the canvas (the frame's own may start above it, where its bar would be). */
function inside(boxes: Map<string, PaperBox>, width: number, height: number) {
  for (const [id, b] of boxes) {
    if (id === "root") continue;
    expect(b.x, id).toBeGreaterThanOrEqual(0);
    expect(b.y, id).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w, id).toBeLessThanOrEqual(width);
    expect(b.y + b.h, id).toBeLessThanOrEqual(height);
  }
}
/** Whether two rectangles overlap by more than a pixel. */
const overlap = (a: Rect, b: Rect) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
const PDFJS_FOLDER = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/`;

/** A page with a PDF beside it, and the viewer's frame URL for it. */
async function pageWithPdf() {
  const device = await createDevice();
  const { body } = await publish(device, {
    "index.html": '<a href="files/a.pdf">a</a>',
    "files/a.pdf": "%PDF-1.4\n%%EOF\n",
  });
  const owner = await sessionCookie(ROOT);
  const viewer = await browserGet(`/a/${body.id}`, owner.cookie);
  const html = await viewer.clone().text();
  const src = await frameSrcOf(viewer);
  return { id: body.id as string, owner, html, src, base: `/c/${tokenOf(src)}/` };
}

describe("which PDF a link or a #file= names", () => {
  it("takes a relative path to a .pdf of the page", () => {
    for (const ok of ["a.pdf", "files/form8.pdf", "A/B/REPORT.PDF", "form 3 a+b.pdf", "x~y@z-1_2.pdf"])
      expect(core.pdfFileOf(ok), ok).toBe(ok);
  });

  it("refuses anything that is not one of the page's own PDFs", () => {
    const refused: unknown[] = [
      "",
      "a.html",
      "a.pdf.html",
      "/files/a.pdf",
      "!artifact/a.pdf",
      "../a.pdf",
      "files/../a.pdf",
      "./a.pdf",
      "files//a.pdf",
      "files/",
      "a.pdf?x=1",
      "a.pdf#page=2",
      "a\\b.pdf",
      "a\nb.pdf",
      `${"x".repeat(509)}.pdf`,
      42,
      null,
      undefined,
      { file: "a.pdf" },
    ];
    for (const bad of refused) expect(core.pdfFileOf(bad), JSON.stringify(bad)).toBe("");
  });

  it("finds the file a link points to under the page's token", () => {
    const at = (href: string) =>
      core.pdfOfLink(new URL(href, "https://artifacts.example/c/tok/index.html"), "artifacts.example", "/c/tok/");
    expect(at("files/a.pdf")).toBe("files/a.pdf");
    expect(at("/c/tok/files/a.pdf?download=0")).toBe("files/a.pdf");
    expect(at("files/form%203%20a%2Bb.pdf")).toBe("files/form 3 a+b.pdf");
    expect(at("FILES/A.PDF")).toBe("FILES/A.PDF");
    expect(at("files/a.html")).toBe("");
    expect(at("/c/other-token/a.pdf")).toBe("");
    expect(at("/a/abcdefghijklmnop")).toBe("");
    expect(at("!artifact/x.pdf")).toBe("");
    expect(at("https://elsewhere.example/c/tok/a.pdf")).toBe("");
    expect(at("files/a%E0%A4%A.pdf")).toBe(""); // not a valid escape
  });

  it("reads the page a PDF link asks for, as PDF viewers do (#page=N)", () => {
    const page = (href: string) => core.pdfPageOf(new URL(href, "https://artifacts.example/c/tok/index.html"));
    expect(page("a.pdf#page=12")).toBe(12);
    expect(page("a.pdf#zoom=100&page=3")).toBe(3);
    for (const none of [
      "a.pdf",
      "a.pdf#page=0",
      "a.pdf#page=-2",
      "a.pdf#page=abc",
      "a.pdf#page=1.5",
      "a.pdf#page=100000",
      "a.pdf#12",
    ])
      expect(page(none), none).toBe(0);
  });
});

describe("the simple layout", () => {
  const two: Tree = { root: { children: ["a", "b"], contentWeight: 1.2 }, a: { children: [] }, b: { children: [] } };

  it("puts the page and its papers side by side in a wide room, and stacks them in a tall one", () => {
    const wide = core.simpleLayout(two, "root", 1200, 800, false);
    const page = wide.boxes.get("root")!,
      a = wide.boxes.get("a")!,
      b = wide.boxes.get("b")!;
    expect(page.bar).toBe(false);
    expect(page.content!.x).toBe(0);
    expect(a.x).toBeGreaterThan(page.content!.x + page.content!.w);
    expect(b.x).toBeGreaterThan(a.x + a.w);
    for (const box of [a, b]) expect(box.h).toBe(800);
    // The page's own content gets 1.2 shares; each paper one.
    expect(page.content!.w / a.w).toBeCloseTo(1.2, 1);

    const tall = core.simpleLayout(two, "root", 500, 900, false);
    const p2 = tall.boxes.get("root")!,
      a2 = tall.boxes.get("a")!,
      b2 = tall.boxes.get("b")!;
    expect(a2.y).toBeGreaterThan(p2.content!.y + p2.content!.h);
    expect(b2.y).toBeGreaterThan(a2.y + a2.h);
    for (const box of [a2, b2]) expect(box.w).toBe(500);
  });

  it("opens a paper's papers inside it, below its bar, and nothing overlaps", () => {
    const tree: Tree = {
      root: { children: ["a", "b"] },
      a: { children: ["c", "d"] },
      b: { children: [] },
      c: { children: ["e"] },
      d: { children: [] },
      e: { children: [] },
    };
    const { boxes } = core.simpleLayout(tree, "root", 1440, 900, false);
    inside(boxes, 1440, 900);
    for (const [parent, kids] of [
      ["a", ["c", "d"]],
      ["c", ["e"]],
    ] as const) {
      const p = boxes.get(parent)!;
      expect(p.bar).toBe(true);
      expect(p.content!.y).toBe(34);
      for (const k of kids) {
        const box = boxes.get(k)!;
        expect(box.x).toBeGreaterThanOrEqual(p.x);
        expect(box.y).toBeGreaterThanOrEqual(p.y + 34);
        expect(box.x + box.w).toBeLessThanOrEqual(p.x + p.w);
        expect(box.y + box.h).toBeLessThanOrEqual(p.y + p.h);
      }
    }
    // What is drawn: each paper's content and the papers with nothing open inside them.
    const drawn: Rect[] = [];
    for (const b of boxes.values())
      drawn.push({ x: b.x + b.content!.x, y: b.y + b.content!.y, w: b.content!.w, h: b.content!.h });
    drawn.forEach((one, i) =>
      drawn.slice(i + 1).forEach((two, j) => expect(overlap(one, two), `${i} ${i + 1 + j}`).toBe(false)),
    );
  });

  it("puts a paper marked before left of the content in a wide room, and above it in a tall one", () => {
    const tree: Tree = {
      root: { children: ["a", "b", "c"] },
      a: { children: [], before: true },
      b: { children: [] },
      c: { children: [] },
    };
    const wide = core.simpleLayout(tree, "root", 1500, 800, false);
    const page = wide.boxes.get("root")!.content!,
      a = wide.boxes.get("a")!,
      b = wide.boxes.get("b")!,
      c = wide.boxes.get("c")!;
    expect(a.x).toBe(0);
    expect(page.x).toBeGreaterThan(a.x + a.w);
    expect(b.x).toBeGreaterThan(page.x + page.w);
    expect(c.x).toBeGreaterThan(b.x + b.w);
    inside(wide.boxes, 1500, 800);
    // One line between each two parts, in the order they are shown: a | page | b | c.
    expect(wide.dividers.map((d) => d.index)).toEqual([0, 1, 2]);
    expect(wide.dividers[0]!.x).toBe(a.x + a.w);
    expect(wide.dividers[1]!.x).toBe(page.x + page.w);

    const tall = core.simpleLayout(tree, "root", 500, 1400, false);
    const p2 = tall.boxes.get("root")!.content!,
      a2 = tall.boxes.get("a")!;
    expect(a2.y).toBe(0);
    expect(p2.y).toBeGreaterThan(a2.y + a2.h);
    inside(tall.boxes, 500, 1400);
  });

  it("keeps the order of the papers before the content, and puts them before it inside a paper too", () => {
    const tree: Tree = {
      root: { children: ["a", "b", "c"] },
      a: { children: [], before: true },
      b: { children: [], before: true },
      c: { children: ["d"] },
      d: { children: [], before: true },
    };
    const { boxes } = core.simpleLayout(tree, "root", 2000, 900, false);
    const a = boxes.get("a")!,
      b = boxes.get("b")!,
      page = boxes.get("root")!.content!;
    expect(a.x + a.w).toBeLessThan(b.x);
    expect(b.x + b.w).toBeLessThan(page.x);
    const c = boxes.get("c")!,
      d = boxes.get("d")!;
    expect(d.x).toBe(c.x);
    expect(d.w).toBe(c.w);
    // c's room is taller than wide, so d goes above c's content, below c's bar.
    expect(d.y).toBe(c.y + 34);
    expect(c.y + c.content!.y).toBeGreaterThan(d.y + d.h);
    inside(boxes, 2000, 900);
  });

  it("puts a line that moves between each two parts of a room", () => {
    const { dividers, boxes } = core.simpleLayout(two, "root", 1200, 800, false);
    expect(dividers.map((d) => [d.parent, d.index, d.axis])).toEqual([
      ["root", 0, "x"],
      ["root", 1, "x"],
    ]);
    const page = boxes.get("root")!,
      a = boxes.get("a")!;
    expect(dividers[0]).toMatchObject({ x: page.content!.w, y: 0, w: 6, h: 800 });
    expect(dividers[1]?.x).toBe(a.x + a.w);
    // A paper given more weight gets more room.
    const heavier = core.simpleLayout({ ...two, a: { children: [], weight: 3 } }, "root", 1200, 800, false);
    expect(heavier.boxes.get("a")!.w).toBeGreaterThan(heavier.boxes.get("b")!.w * 2);
  });

  it("keeps each part at its smallest while there is room for that, and shares by weight", () => {
    expect(core.shares(500, [1, 1, 1], 160).map(Math.round)).toEqual([167, 167, 167]);
    expect(core.shares(1000, [3, 1, 0.2], 160).map(Math.round)).toEqual([630, 210, 160]);
    // No room for the smallest: by weight only.
    expect(core.shares(300, [1, 1, 1], 160).map(Math.round)).toEqual([100, 100, 100]);
    expect(core.shares(300, [0, -1, Number.NaN], 0).map(Math.round)).toEqual([100, 100, 100]);
    const sizes = core.shares(997, [1.2, 1, 1, 1], 160);
    expect(sizes.reduce((a, b) => a + b, 0)).toBeCloseTo(997, 6);
  });

  it("gives a floating paper's canvas a bar above its content", () => {
    const { boxes } = core.simpleLayout({ f: { children: ["g"] }, g: { children: [] } }, "f", 480, 360, true);
    expect(boxes.get("f")).toMatchObject({ x: 0, y: 0, w: 480, h: 360, bar: true });
    expect(boxes.get("f")!.content!.y).toBe(34);
    expect(boxes.get("g")!.y).toBe(34);
  });

  it("knows which way a room's papers go, for where a drop goes", () => {
    const room = { x: 0, y: 0, w: 900, h: 600 };
    expect(core.axisOf(room, { x: 0, y: 0, w: 400, h: 600 }, [{ x: 406, y: 0, w: 494, h: 600 }])).toBe("x");
    expect(core.axisOf(room, { x: 0, y: 0, w: 900, h: 300 }, [{ x: 0, y: 306, w: 900, h: 294 }])).toBe("y");
    expect(core.axisOf(room, room, [])).toBe("x");
    expect(core.axisOf({ x: 0, y: 0, w: 400, h: 800 }, room, [])).toBe("y");
  });

  it("keeps a floating paper inside the area, and floats it near where it was", () => {
    expect(core.clampBox({ x: 900, y: 700, w: 400, h: 300 }, 1000, 800)).toEqual({ x: 600, y: 500, w: 400, h: 300 });
    expect(core.clampBox({ x: -50, y: -20, w: 400, h: 300 }, 1000, 800)).toEqual({ x: 0, y: 0, w: 400, h: 300 });
    expect(core.clampBox({ x: 10, y: 10, w: 5000, h: 5000 }, 1000, 800)).toEqual({ x: 0, y: 0, w: 1000, h: 800 });
    expect(core.clampBox({ x: 10, y: 10, w: 20, h: 20 }, 1000, 800)).toEqual({ x: 10, y: 10, w: 240, h: 180 });
    for (const [w, h] of [
      [1280, 860],
      [700, 500],
      [360, 300],
      [200, 150],
    ] as const) {
      const box = core.floatBoxNear({ x: 300, y: 200, w: 600, h: 500 }, w, h);
      expect(box.x, `${w}x${h}`).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(w);
      expect(box.y + box.h).toBeLessThanOrEqual(h);
    }
  });

  it("is the layout unless paper-in-paper is picked", () => {
    expect(core.layoutChoice("pip")).toBe("pip");
    for (const other of ["simple", null, "", "PIP", "auto", 1])
      expect(core.layoutChoice(other), String(other)).toBe("simple");
  });
});

describe("the papers kept for a page", () => {
  const page = "abcdefghij012345";
  it("reads back pages, PDFs, their places and sizes, and what is open inside them", () => {
    const saved = core.savedPapers({
      v: 1,
      cw: 0.8,
      kids: [
        {
          page,
          version: 3,
          hash: "#a",
          before: true,
          w: 1.5,
          cw: 1,
          float: null,
          kids: [{ pdf: "files/a.pdf", owner: page, page: 2, kids: [] }],
        },
        { page, version: 0, hash: "", w: 1, cw: 1.2, float: { x: 10, y: 20, w: 400, h: 300 }, kids: [] },
      ],
    });
    expect(saved).not.toBeNull();
    expect(saved!.cw).toBe(0.8);
    expect(saved!.kids[0]).toMatchObject({ page, version: 3, hash: "#a", before: true, w: 1.5, float: null });
    expect((saved!.kids[0]!.kids as unknown[])[0]).toMatchObject({
      pdf: "files/a.pdf",
      owner: page,
      page: 2,
      before: false,
    });
    expect(saved!.kids[1]).toMatchObject({ before: false, float: { x: 10, y: 20, w: 400, h: 300 } });
  });

  it("leaves out what is malformed, and gives nothing when nothing is left", () => {
    expect(core.savedPapers(null)).toBeNull();
    expect(core.savedPapers({ v: 2, kids: [{ page }] })).toBeNull();
    expect(
      core.savedPapers({
        v: 1,
        kids: [{ page: "../x" }, { pdf: "../../etc", owner: page }, { pdf: "a.pdf", owner: "no" }],
      }),
    ).toBeNull();
    const one = core.savedPapers({ v: 1, cw: "big", kids: [{ page, w: 1e9, cw: -5, float: { x: "a" } }, 7, null] });
    expect(one!.cw).toBe(1.2);
    expect(one!.kids).toHaveLength(1);
    expect(one!.kids[0]).toMatchObject({ w: 50, cw: 0.05, float: null });
  });

  it("keeps at most as many papers as can be open", () => {
    const many = core.savedPapers({ v: 1, kids: Array.from({ length: 40 }, () => ({ page })) });
    expect(many!.kids).toHaveLength(30);
  });
});

describe("paper-in-paper's layout", () => {
  /** A page with "count" papers open in it, in a canvas of width × height. */
  function opened(count: number) {
    const engine = pip.createEngine({ bar: 34 });
    engine.add("root", null, null, "Page");
    const ids = Array.from({ length: count }, (_, i) => `p${i}`);
    for (const id of ids) engine.add(id, "root", null, `Paper ${id}`);
    return { engine, ids };
  }

  it("lays out every open paper inside the canvas, and the page's frame without a bar", () => {
    const { engine, ids } = opened(3);
    engine.add("c", "p0", null, "Inside");
    const { boxes, labels, gone } = engine.layout(1440, 900, false);
    expect([...boxes.keys()].sort()).toEqual(["c", "p0", "p1", "p2", "root"]);
    expect(labels).toEqual([]);
    expect(gone).toEqual([]);
    inside(boxes, 1440, 900);
    // The page's own frame starts at the top of the canvas: its bar is laid out above it, cut off.
    const page = boxes.get("root")!;
    expect(page.bar).toBe(false);
    expect(page.y + page.content!.y).toBe(0);
    for (const id of ids) expect(boxes.get(id)!.bar, id).toBe(true);
    const p0 = boxes.get("p0")!,
      c = boxes.get("c")!;
    expect(c.x).toBeGreaterThanOrEqual(p0.x);
    expect(c.y).toBeGreaterThanOrEqual(p0.y + 34);
  });

  it("gives the paper the reader uses more room, and folds the others into tabs when the room runs out", () => {
    const { engine, ids } = opened(5);
    const area = (pl: Placement, id: string) => pl.boxes.get(id)!.w * pl.boxes.get(id)!.h;
    const before = engine.layout(1400, 900, false);
    expect(before.labels).toEqual([]);
    for (let i = 0; i < 12; i++) engine.focus("p4");
    const after = engine.layout(1400, 900, false);
    expect(area(after, "p4")).toBeGreaterThan(area(before, "p4"));
    expect(after.labels).toEqual([]);
    // A smaller canvas: no paper gets smaller than 240 × 180, so the least used fold into tabs.
    const small = engine.layout(640, 480, false);
    expect(small.labels.length).toBeGreaterThan(0);
    expect(small.labels.map((l) => l.id)).not.toContain("p4");
    for (const [id, box] of small.boxes)
      if (id !== "root" && box.content)
        expect(Math.min(box.content.w, box.content.h + 34), id).toBeGreaterThanOrEqual(150);
    for (const label of small.labels) {
      expect(ids).toContain(label.id);
      expect(label.y).toBeGreaterThanOrEqual(0);
      expect(label.y + label.h).toBeLessThanOrEqual(480);
      // A folded paper with nothing open inside has only its tab.
      const box = small.boxes.get(label.id);
      if (box) expect(box.content).toBeNull();
    }
    // Asking for a folded paper (its tab, or its link again) brings it back.
    const folded = small.labels.find((l) => !small.boxes.has(l.id))!.id;
    engine.reveal(folded);
    const back = engine.layout(640, 480, false);
    expect(back.boxes.get(folded)!.content).not.toBeNull();
    expect(back.labels.map((l) => l.id)).not.toContain(folded);
  });

  it("moves and closes papers, keeps the order it is given, and names the papers it closed itself", () => {
    const { engine } = opened(3);
    engine.add("x", "root", "p1", "Before p1");
    const order = (pl: Placement) =>
      [...pl.boxes.entries()]
        .filter(([id]) => id !== "root")
        .sort((m, n) => m[1].x - n[1].x || m[1].y - n[1].y)
        .map(([id]) => id);
    expect(order(engine.layout(1600, 600, false))).toEqual(["p0", "x", "p1", "p2"]);
    engine.move("p2", "p0", null);
    const moved = engine.layout(1600, 600, false);
    const p0 = moved.boxes.get("p0")!,
      p2 = moved.boxes.get("p2")!;
    expect(p2.x).toBeGreaterThanOrEqual(p0.x);
    expect(p2.x + p2.w).toBeLessThanOrEqual(p0.x + p0.w);
    engine.remove("p0");
    const closed = engine.layout(1600, 600, false);
    expect([...closed.boxes.keys()].sort()).toEqual(["p1", "root", "x"]);
    expect(closed.gone).toEqual([]);
    // In a canvas far too small, it folds and then closes papers on its own: the viewer closes them too.
    const small = opened(9).engine;
    for (let round = 0; round < 40; round++) small.focus(`p${round % 2}`);
    const crowded = small.layout(420, 300, false);
    expect(crowded.gone.length + crowded.labels.length).toBeGreaterThan(0);
    for (const id of crowded.gone) expect(crowded.boxes.has(id)).toBe(false);
  });

  it("lays out a floating paper's canvas with its bar", () => {
    const engine = pip.createEngine({ bar: 34 });
    engine.add("f", null, null, "Floating");
    engine.add("g", "f", null, "Inside");
    const { boxes } = engine.layout(480, 360, true);
    expect(boxes.get("f")).toMatchObject({ x: 0, y: 0, w: 480, h: 360, bar: true });
    expect(boxes.get("g")!.y).toBeGreaterThanOrEqual(34);
    engine.remove("f");
    expect(engine.layout(480, 360, true).boxes.size).toBe(0);
  });
});

describe("what may be carried into the paper", () => {
  const ID = "abcdefghijklmnop";

  it("reads a link to another page, with its version and #fragment", () => {
    expect(core.pageOfPath(`/a/${ID}`)).toEqual({ page: ID, version: 0, hash: "" });
    expect(core.pageOfPath(`/a/${ID}/`)).toEqual({ page: ID, version: 0, hash: "" });
    expect(core.pageOfPath(`/a/${ID}/v/12#part-2`)).toEqual({ page: ID, version: 12, hash: "#part-2" });
    for (const bad of [
      `/a/${ID.toUpperCase()}`,
      "/a/short",
      `/a/${ID}/v/0`,
      `/a/${ID}/edit`,
      `/a/${ID}/v/1/x`,
      `https://elsewhere.example/a/${ID}`,
      `/a/${ID}#a b`,
      `/a/${ID}#"x"`,
      42,
      null,
    ]) {
      expect(core.pageOfPath(bad), String(bad)).toBeNull();
    }
  });

  it("takes a page, or a PDF of the frame that sent it, and nothing else", () => {
    expect(core.itemFrom({ pdf: "files/a.pdf", label: "A" }, "/c/tok/")).toEqual({
      pdf: "files/a.pdf",
      base: "/c/tok/",
      page: 0,
    });
    expect(core.itemFrom({ pdf: "files/a.pdf", page: 7 }, "/c/tok/")).toEqual({
      pdf: "files/a.pdf",
      base: "/c/tok/",
      page: 7,
    });
    expect(core.itemFrom({ pdf: "files/a.pdf", page: "7; x" }, "/c/tok/")).toEqual({
      pdf: "files/a.pdf",
      base: "/c/tok/",
      page: 0,
    });
    expect(core.itemFrom({ pdf: "files/a.pdf" }, "")).toBeNull();
    expect(core.itemFrom({ pdf: "../a.pdf" }, "/c/tok/")).toBeNull();
    expect(core.itemFrom({ page: ID, version: 3, hash: "#x", label: "X" }, "")).toEqual({
      page: ID,
      version: 3,
      hash: "#x",
    });
    expect(core.itemFrom({ page: ID, version: -1, hash: "#a b" }, "")).toEqual({ page: ID, version: 0, hash: "" });
    expect(core.itemFrom({ page: ID, version: 1.5 }, "")).toEqual({ page: ID, version: 0, hash: "" });
    for (const bad of [{ page: "nope" }, { page: `${ID}x` }, {}, null, "files/a.pdf", 42])
      expect(core.itemFrom(bad, "/c/tok/"), JSON.stringify(bad)).toBeNull();
  });
});

describe("a page in the paper", () => {
  /** Asks for another ten minutes of a content URL's lease, as the paper's script does. */
  const renew = (id: string, who: { cookie: string; csrf: string }, token: string) =>
    SELF.fetch(`${ORIGIN}/a/${id}/lease`, {
      method: "POST",
      headers: { cookie: who.cookie, origin: ORIGIN, "x-csrf": who.csrf, "content-type": "application/json" },
      body: JSON.stringify({ token }),
      redirect: "manual",
    });

  it("gets a content URL with a lease the viewer can renew, and the page's title", async () => {
    const { id, owner } = await pageWithPdf();
    const plain = (await (await browserGet(`/a/${id}/token`, owner.cookie)).json()) as { src: string; title: string };
    expect(claimsOf(plain.src).l).toBeUndefined(); // the source editor's, as before
    expect(plain.title).toBe("Test page");
    const leased = (await (await browserGet(`/a/${id}/token?lease=1`, owner.cookie)).json()) as {
      src: string;
      exp: number;
      title: string;
      version: number;
    };
    expect(claimsOf(leased.src)).toMatchObject({
      a: id,
      v: 1,
      u: owner.userId,
      l: expect.stringMatching(/^[0-9a-z]{16}$/),
    });
    expect(leased.title).toBe("Test page");
    expect(leased.version).toBe(1);
    const res = await renew(id, owner, tokenOf(leased.src));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { exp: number }).exp).toBeGreaterThanOrEqual(leased.exp);
    // Only the person it was made for renews it.
    expect((await renew(id, await sessionCookie(ROOT), tokenOf(leased.src))).status).toBe(400);
  });

  it("is not given for a page the person may not see", async () => {
    const owner = await sessionCookie(ROOT);
    const outsider = await sessionCookie("viewer");
    const hidden = (
      await publish(
        await createDevice(),
        { "index.html": "<p>members only</p>" },
        { project: "Closed paper", title: "Closed" },
      )
    ).body.id as string;
    await browserPost("/projects/Closed%20paper", owner.cookie, { csrf: owner.csrf, access: "members" });
    expect((await browserGet(`/a/${hidden}/token?lease=1`, outsider.cookie)).status).toBe(404);
    expect((await browserGet(`/a/${hidden}/token?lease=1`, owner.cookie)).status).toBe(200);
    expect((await browserGet("/a/zzzzzzzzzzzzzzzz/token?lease=1", owner.cookie)).status).toBe(404);
  });
});

describe("the paper's download button", () => {
  it("makes a short-lived content URL for a PDF of the page when it is followed", async () => {
    const { id, owner } = await pageWithPdf();
    const res = await browserGet(`/a/${id}/file?v=1&path=${encodeURIComponent("files/a.pdf")}`, owner.cookie);
    expect(res.status).toBe(302);
    const to = res.headers.get("location")!;
    expect(to).toMatch(/^\/c\/[^/]+\/files\/a\.pdf$/);
    // No lease: it runs out in ten minutes, whoever has it.
    expect(claimsOf(to)).toMatchObject({ a: id, v: 1, u: owner.userId });
    expect(claimsOf(to).l).toBeUndefined();
    expect((await SELF.fetch(`${ORIGIN}${to}`)).headers.get("content-type")).toBe("application/pdf");
  });

  it("gives nothing but the page's own PDFs, and only to people who may see the page", async () => {
    const { id, owner } = await pageWithPdf();
    for (const path of ["index.html", "files/nothing.pdf", "../files/a.pdf", "files/../files/a.pdf", ""]) {
      expect((await browserGet(`/a/${id}/file?path=${encodeURIComponent(path)}`, owner.cookie)).status, path).toBe(404);
    }
    expect((await browserGet(`/a/${id}/file?v=9&path=files%2Fa.pdf`, owner.cookie)).status).toBe(404);
    // Signed out: to sign in, not to the file.
    expect((await browserGet(`/a/${id}/file?path=files%2Fa.pdf`)).headers.get("location") ?? "").not.toMatch(/^\/c\//);
    const outsider = await sessionCookie("viewer");
    const hidden = (
      await publish(
        await createDevice(),
        { "index.html": "x", "a.pdf": "%PDF-1.4\n" },
        { project: "Closed download", title: "Closed" },
      )
    ).body.id as string;
    await browserPost("/projects/Closed%20download", owner.cookie, { csrf: owner.csrf, access: "members" });
    expect((await browserGet(`/a/${hidden}/file?path=a.pdf`, outsider.cookie)).status).toBe(404);
  });
});

describe("the PDF screen", () => {
  it("is served beside every page, with PDF.js at one pinned version and its integrity hashes", async () => {
    const { src } = await pageWithPdf();
    const res = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/pdf.html")}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await res.text();
    // The import map comes before the script that imports PDF.js, so its hashes apply.
    expect(html.indexOf('<script type="importmap">')).toBeLessThan(html.indexOf('<script src="pdf.js">'));
    const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(html)![1]!) as {
      integrity: Record<string, string>;
    };
    for (const m of Object.values(PDFJS_MODULES)) {
      expect(m.url.startsWith(PDFJS_FOLDER), m.url).toBe(true);
      expect(map.integrity[m.url], m.url).toBe(m.integrity);
      expect(m.integrity).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
    }
    expect(html).toMatch(
      new RegExp(
        `<link rel="stylesheet" href="${PDFJS_FOLDER.replaceAll(".", "\\.")}web/pdf_viewer\\.css" integrity="sha384-[A-Za-z0-9+/]{64}" crossorigin="anonymous">`,
      ),
    );
  });

  it("runs in the same sandbox, and only it may fetch PDF.js's data from the pinned folder", async () => {
    const { src } = await pageWithPdf();
    const screen = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/pdf.html")}`);
    const csp = screen.headers.get("content-security-policy")!;
    expect(csp.startsWith(`sandbox ${SANDBOX_FLAGS};`)).toBe(true);
    expect(csp).toContain(`connect-src 'self' ${ORIGIN} ${PDFJS_FOLDER};`);
    // The page itself and its other files keep the plain policy.
    for (const path of ["index.html", "files/a.pdf", "!artifact/pdf.js"]) {
      const other = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, path)}`);
      expect(other.status, path).toBe(200);
      expect(other.headers.get("content-security-policy"), path).toContain(`connect-src 'self' ${ORIGIN};`);
    }
  });

  it("serves its script, which parses and imports the pinned modules, and its styles", async () => {
    const { src } = await pageWithPdf();
    const js = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/pdf.js")}`);
    expect(js.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await js.text();
    expect(text).toBe(PDF_JS);
    expect(() => new Function(text)).not.toThrow();
    for (const m of Object.values(PDFJS_MODULES)) expect(text).toContain(JSON.stringify(m.url).slice(1, -1));
    const css = await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/pdf.css")}`);
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(await css.text()).toContain(".container {");
  });
});

describe("the paper in the viewer", () => {
  it("has the papers' parts in the frame's area, for the frame's own files", async () => {
    const { html, base, owner } = await pageWithPdf();
    expect(html).toContain('<script src="/assets/paper.js" defer=""></script>');
    expect(html).toMatch(/<div id="frame-area" class="frame-area" [^>]*><iframe id="frame" /);
    // The papers' files are the frame's: the same token, which the viewer keeps renewing.
    expect(html).toContain(`data-base="${base}"`);
    // For renewing the lease of another page shown in a paper.
    expect(html).toContain(`data-csrf="${owner.csrf}"`);
    // Which page and version the frame shows, for the download button.
    expect(html).toMatch(/data-id="[0-9a-z]{16}" data-version="1"/);
    for (const id of ["paper-template", "paper-ghost", "paper-zone", "paper-marker", "paper-tip"])
      expect(html, id).toContain(`id="${id}"`);
    // A paper's frame has the same sandbox, and is empty until the script opens something in it.
    expect(html).toMatch(new RegExp(`<iframe class="pp-frame" sandbox="${SANDBOX_FLAGS}" title="[^"]+"></iframe>`));
    for (const part of ["pp-kind", "pp-open", "pp-download", "pp-float", "pp-close", "pp-note"])
      expect(html, part).toMatch(new RegExp(`class="([^"]* )?${part}[ "]`));
    // The buttons say what they do, not only show an icon.
    for (const word of ["Go to page", "Download", "Float", "Close", "Opens here", "Put back"])
      expect(html, word).toContain(word);
  });

  it("lets the reader pick how papers are arranged, in the page's menu", async () => {
    const { html } = await pageWithPdf();
    expect(html).toContain('<input type="radio" name="paper-layout" value="simple"/>');
    expect(html).toContain('<input type="radio" name="paper-layout" value="pip"/>');
  });

  it("serves paper-in-paper's layout as a script of its own, which parses", async () => {
    const res = await SELF.fetch(`${ORIGIN}/assets/paper-pip.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await res.text();
    expect(text).toBe(PAPER_PIP_JS);
    expect(text).toMatch(/^\/\*! @keyhole-koro\/paper-in-paper \S+.* MIT License/);
    expect(() => new Function(text)).not.toThrow();
    // The viewer's own script loads it only when the reader picks it.
    expect(PAPER_JS).toContain('s.src = "/assets/paper-pip.js"');
  });

  it("serves the paper's script, which parses", async () => {
    const res = await SELF.fetch(`${ORIGIN}/assets/paper.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    const text = await res.text();
    expect(text).toBe(PAPER_JS);
    expect(() => new Function(text)).not.toThrow();
  });

  it("is asked for by the page's link script, which parses", async () => {
    const { src } = await pageWithPdf();
    const nav = await (await SELF.fetch(`${ORIGIN}${src.replace(/index\.html$/, "!artifact/nav.js")}`)).text();
    expect(nav).toContain('type: "artifact:paper"');
    expect(nav).toContain("function pdfOfLink(");
    for (const type of [
      "artifact:carry",
      "artifact:carry-move",
      "artifact:carry-drop",
      "artifact:carry-cancel",
      "artifact:carry-off",
      "artifact:touch",
    ])
      expect(nav, type).toContain(`"${type}"`);
    // Links are read as the browser reads them, <base href> included.
    expect(nav).toContain("document.baseURI");
    expect(nav).not.toContain("location.href); }");
    expect(() => new Function(nav)).not.toThrow();
  });
});
