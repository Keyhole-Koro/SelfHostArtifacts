/** The papers in a page: what they can show, what is open where, and what is kept of that. */
import { describe, expect, it } from "@rolltop/testing";
import type { Engine } from "../src/pages/papers/engine.ts";
import { isPageItself, itemFrom, pageOfPath, type Source } from "../src/pages/papers/items.ts";
import { itemOf, readSaved, toSave } from "../src/pages/papers/saved.ts";
import { divide, type Paper, Papers, type Sheet } from "../src/pages/papers/state.ts";
import { pathOfPage } from "../src/render/links.ts";

const ID = "abcdefghijklmnop";
const source: Source = { id: ID, version: 1, base: "/c/token/" };

describe("what may be carried into the paper", () => {
  it("reads a link to another page, with its version and #fragment", () => {
    expect(pageOfPath(`/a/${ID}`)).toEqual({ page: ID, hash: "" });
    expect(pageOfPath(`/a/${ID}/`)).toEqual({ page: ID, hash: "" });
    expect(pageOfPath(`/a/${ID}/v/12#part-2`)).toEqual({ page: ID, version: 12, hash: "#part-2" });
    for (const path of [`/a/${ID}`, `/a/${ID}/v/12#part-2`]) expect(pathOfPage(pageOfPath(path)!)).toBe(path);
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
    ])
      expect(pageOfPath(bad), String(bad)).toBeUndefined();
  });

  it("takes a page, or a PDF of the frame that sent it, and nothing else", () => {
    expect(itemFrom({ pdf: "files/a.pdf", label: "A" }, source)).toEqual({ pdf: "files/a.pdf", source });
    expect(itemFrom({ pdf: "files/a.pdf", page: 7 }, source)).toEqual({ pdf: "files/a.pdf", source, page: 7 });
    expect(itemFrom({ pdf: "files/a.pdf", page: "7; x" }, source)).toEqual({ pdf: "files/a.pdf", source });
    expect(itemFrom({ pdf: "files/a.pdf" }, undefined)).toBeUndefined();
    expect(itemFrom({ pdf: "../a.pdf" }, source)).toBeUndefined();
    const page = { page: ID, version: 3, hash: "#x" };
    expect(itemFrom({ ...page, label: "X" }, undefined)).toEqual(page);
    expect(itemFrom({ page: ID, version: -1, hash: "#a b" }, undefined)).toEqual({ page: ID, hash: "" });
    expect(itemFrom({ page: ID, version: 1.5 }, undefined)).toEqual({ page: ID, hash: "" });
    for (const bad of [{ page: "nope" }, { page: `${ID}x` }, {}, null, "files/a.pdf", 42])
      expect(itemFrom(bad, source), JSON.stringify(bad)).toBeUndefined();
  });

  it("knows a link to a place in the page itself from one to another version of it, or to another page", () => {
    const leads = (path: string, from = source) => isPageItself(pageOfPath(path)!, from);
    expect([leads(`/a/${ID}#boats`), leads(`/a/${ID}/v/1#boats`)]).toEqual([true, true]);
    expect([leads(`/a/${ID}/v/2#boats`), leads(`/a/${"z".repeat(16)}#boats`)]).toEqual([false, false]);
    expect(isPageItself({ page: ID, hash: "" }, undefined)).toBe(false);
  });
});

/** A page, how to open papers in it, and all that the engines of its canvases are told. */
function page() {
  const papers = new Papers("Harbor", source);
  const open = (parent: Sheet = papers.page, next?: Paper): Paper =>
    papers.open({ page: ID, hash: `#${papers.all.length}` }, { parent, next });
  const told: string[] = [];
  const tell =
    (command: string) =>
    (...about: (string | null)[]) =>
      void told.push([command, ...about].join(" "));
  const engine: Engine = {
    kind: "pip",
    add: tell("add"),
    remove: tell("remove"),
    move: tell("move"),
    focus: tell("focus"),
    reveal: tell("reveal"),
    title: tell("title"),
    layout: () => ({ boxes: new Map(), dividers: [], labels: [], gone: [] }),
  };
  /** What has been told since the last time. */
  const news = () => told.splice(0);
  return { papers, root: papers.page, open, news, engine };
}

describe("open papers", () => {
  it("are at most thirty, and at most eight in each other", () => {
    const { papers, root, open } = page();
    let deepest: Sheet = root;
    for (let depth = 0; depth < 8; depth++) {
      expect(papers.isFull(deepest)).toBe(false);
      deepest = open(deepest);
    }
    expect(papers.isFull(deepest)).toBe(true);
    expect(papers.isFull(root)).toBe(false);
    while (papers.all.length < 30) open();
    expect(papers.isFull(root)).toBe(true);
  });

  it("are found by what they show, in the sheet where they are", () => {
    const { papers, root, open } = page();
    const boat = open();
    const sails = papers.open({ pdf: "plans/sails.pdf", source, page: 2 }, { parent: boat });
    expect(sails.title).toBe("sails.pdf");
    expect(papers.find(root, { page: ID, hash: "#0" })).toBe(boat);
    expect(papers.find(root, { page: ID, version: 1, hash: "#0" })).toBeUndefined();
    expect(papers.find(boat, { pdf: "plans/sails.pdf", source, page: 2 })).toBe(sails);
    expect(papers.find(boat, { pdf: "plans/other.pdf", source, page: 2 })).toBeUndefined();
    expect(papers.find(root, { pdf: "plans/sails.pdf", source, page: 2 })).toBeUndefined();
    // Another place in a page, or another page of a PDF, is the same paper.
    expect(papers.find(root, { page: ID, hash: "#1" })).toBe(boat);
    expect(papers.find(boat, { pdf: "plans/sails.pdf", source })).toBe(sails);
    expect(papers.find(boat, { pdf: "plans/sails.pdf", source, page: 7 })).toBe(sails);
  });

  it("move with all that is in them, float, and go back to where they were", () => {
    const { papers, root, open } = page();
    const [boat, garden] = [open(), open()];
    const engine = open(boat);
    papers.move(garden, { parent: root, next: boat, before: true });
    expect(root.children).toEqual([garden, boat]);
    expect(papers.partsOf(root)).toEqual([garden, root.content, boat]);
    papers.float(garden, { x: 1, y: 2, w: 300, h: 200 });
    expect(papers.inRoom(root)).toEqual([boat]);
    papers.putBack(garden);
    expect(papers.partsOf(root)).toEqual([garden, root.content, boat]);
    expect(garden.floated).toEqual({ x: 1, y: 2, w: 300, h: 200 });
    papers.move(boat, { parent: garden });
    expect([boat.parent, engine.parent]).toEqual([garden, boat]);
    papers.close(garden);
    expect(papers.sheets).toEqual([root]);
  });

  it("come to the top when they, or what is in them, are touched", () => {
    const { papers, root, open } = page();
    const [boat, garden, kites] = [open(), open(), open()];
    const engine = open(boat);
    for (const paper of [boat, garden]) papers.float(paper, { x: 0, y: 0, w: 300, h: 200 });
    const stack = () => papers.canvases.map((canvas) => canvas.root);
    papers.touch(engine);
    expect(stack()).toEqual([root, garden, boat]);
    expect(papers.focused).toBe(engine);
    papers.touch(kites);
    papers.touch(root);
    expect(stack()).toEqual([root, garden, boat]);
    expect(papers.focused).toBeUndefined();
    papers.touch(garden);
    papers.close(garden);
    expect(papers.focused).toBeUndefined();
  });

  it("are left in turn, the one that was used last first, whatever is touched between them", () => {
    const { papers, root, open } = page();
    expect(papers.lastUsed).toBeUndefined();
    const [boat, garden, kites] = [open(), open(), open()];
    for (const sheet of [kites, boat, garden, root]) papers.touch(sheet);
    const left: (Paper | undefined)[] = [];
    while (papers.lastUsed) {
      left.push(papers.lastUsed);
      papers.close(papers.lastUsed);
    }
    expect(left).toEqual([garden, boat, kites]);
  });

  it("share what two of them have when the line between them moves", () => {
    const { papers, root, open } = page();
    const boat = open();
    boat.weight = 2.8;
    divide(root.content, boat, 0.25);
    expect([root.content.weight, boat.weight]).toEqual([1, 3]);
    expect(papers.partsOf(root)).toEqual([root.content, boat]);
  });

  it("stay when they float out of a paper that an engine closes", () => {
    const { papers, root, open } = page();
    const [boat, garden] = [open(), open()];
    const engine = open(boat);
    const oil = open(engine);
    papers.float(oil, { x: 0, y: 0, w: 300, h: 200 });
    papers.closeFolded(boat);
    expect(root.children).toEqual([oil, garden]);
    expect(oil.parent).toBe(root);
    expect(papers.sheets).toEqual([root, garden, oil]);
  });

  it("are told to the engine of the canvas where they are", () => {
    const { papers, root, open, engine, news } = page();
    const boat = open();
    papers.layOutWith(() => engine);
    expect(news()).toEqual(["add root   Harbor", "add p1 root  …"]);
    const garden = open(root, boat);
    const oars = open(boat);
    expect(news()).toEqual(["add p2 root p1 …", "add p3 p1  …"]);
    papers.rename(garden, "Garden");
    papers.move(garden, { parent: root });
    papers.makeRoom(garden);
    papers.reveal(garden);
    expect(news()).toEqual(["title p2 Garden", "move p2 root ", "focus p2", "reveal p2"]);
    papers.float(boat, { x: 0, y: 0, w: 300, h: 200 });
    papers.reveal(boat); // it is not folded away
    expect(news()).toEqual(["remove p1", "add p1   …", "add p3 p1  …"]);
    papers.move(garden, { parent: boat, next: oars });
    expect(news()).toEqual(["remove p2", "add p2 p1 p3 Garden"]);
    papers.putBack(boat);
    expect(news()).toEqual(["add p1 root  …", "add p2 p1 p3 Garden", "add p3 p1  …"]);
    papers.close(boat);
    expect(news()).toEqual(["remove p1"]);
    papers.layOutWith(() => undefined);
    open();
    expect(news()).toEqual([]);
  });
});

describe("the papers kept for a page", () => {
  it("reads back pages, PDFs, their places and sizes, and what is open inside them", () => {
    const { papers, root, open } = page();
    const boat = papers.open({ page: ID, version: 3, hash: "#a" }, { parent: root, before: true });
    const sails = papers.open({ pdf: "files/sails.pdf", source, page: 2 }, { parent: boat });
    const garden = open();
    Object.assign(boat, { weight: 1.5, content: { weight: 1.00049 } });
    root.content.weight = 0.88;
    garden.weight = 1.32;
    papers.float(garden, { x: 10, y: 20, w: 400, h: 300 });
    const saved = readSaved(JSON.parse(JSON.stringify(toSave(papers))));
    expect(saved).toEqual({
      v: 1,
      cw: 0.88,
      kids: [
        {
          ...{ page: ID, version: 3, hash: "#a", before: true, w: 1.5, cw: 1, float: null },
          kids: [{ pdf: "files/sails.pdf", owner: ID, page: 2, before: false, w: 1, cw: 1.2, float: null, kids: [] }],
        },
        {
          ...{ page: ID, version: 0, hash: "#2", before: false, w: 1.32, cw: 1.2, kids: [] },
          float: { x: 10, y: 20, w: 400, h: 300 },
        },
      ],
    });
    expect(itemOf(saved!.kids[0]!, papers)).toEqual(boat.item);
    expect(itemOf(saved!.kids[1]!, papers)).toEqual(garden.item);
    expect(itemOf(saved!.kids[0]!.kids[0]!, papers)).toEqual(sails.item);
    expect(itemOf({ ...saved!.kids[0]!.kids[0]!, owner: "ponmlkjihgfedcba" }, papers)).toBeUndefined();
    // What still waits for its page is kept as it was.
    papers.close(sails);
    boat.waiting = saved!.kids[0]!.kids;
    expect(toSave(papers)).toEqual(saved);
  });

  it("leaves out what is malformed, and gives nothing when nothing is left", () => {
    expect(readSaved(null)).toBeUndefined();
    expect(readSaved({ v: 2, kids: [{ page: ID }] })).toBeUndefined();
    const bad = [{ page: "../x" }, { pdf: "../../etc", owner: ID }, { pdf: "a.pdf", owner: "no" }];
    expect(readSaved({ v: 1, kids: bad })).toBeUndefined();
    const one = readSaved({ v: 1, cw: "big", kids: [{ page: ID, w: 1e9, cw: -5, float: { x: "a" } }, 7, null] });
    expect(one!.cw).toBe(1.2);
    expect(one!.kids).toHaveLength(1);
    expect(one!.kids[0]).toMatchObject({ w: 50, cw: 0.05, float: null });
  });

  it("keeps at most as many papers as can be open", () => {
    const many = readSaved({ v: 1, kids: Array.from({ length: 40 }, () => ({ page: ID })) });
    expect(many!.kids).toHaveLength(30);
    let deep: object = { page: ID };
    for (let depth = 0; depth < 10; depth++) deep = { page: ID, kids: [deep] };
    expect(JSON.stringify(readSaved({ v: 1, kids: [deep] })).split(ID)).toHaveLength(9);
  });
});
