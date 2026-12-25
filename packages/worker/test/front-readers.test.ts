/** What the screens of a project tell somebody invited, who may answer nothing and may not see everything. */
import type { FrontStep } from "@artifact/shared";
import { beforeAll, describe, expect, it } from "@artifact/testing";
import { D1 } from "./support/d1.ts";
import {
  begin,
  blocks,
  change,
  guest,
  issue,
  json,
  owner,
  page,
  partOf,
  read,
  see,
  wordsOf,
} from "./support/project.ts";
import { env } from "./support/runtime.ts";

const centre = async (path: string, who = guest) =>
  wordsOf(partOf((await see(path, who)).html, 'data-region="centre"'));

beforeAll(async () => {
  await begin();
  await json("POST", "/api/v1/issues/trackers", { project: "Harbor", key: "HAR" });
  await json("POST", "/api/v1/issues/trackers", { project: "Vault", key: "VAU" });
  await env.DB.prepare("update spaces set access = 'members' where name = 'Vault'").run();
  await issue("Vault", "Change the lock");
  await issue("Harbor", "Order paint");
  await issue("Harbor", "Paint the pier", { state: "todo", blocked_by: ["VAU-1", "HAR-1"] });
  await issue("Harbor", "Which rope?", { state: "todo", decision: "Hemp or steel?" });
});

describe("somebody invited", () => {
  it("reads of no issue that keeps another one waiting in a project that they do not see", async () => {
    expect(await centre("/p/Harbor/issues", owner)).toContain("blocked by HAR-1, VAU-1");
    expect(await centre("/p/Harbor/issues")).toMatch(/Paint the pier HAR-2 blocked by HAR-1 \d/);
  });

  it("does not learn that something waits for the owner, neither from a front nor by asking for it", async () => {
    const open = (more: object) => ({ of: "issues", take: "count", ...more }) as const;
    const list = (id: string, more: object): FrontStep => ({
      put: { id, show: "list", of: "issues", ...more },
      in: "centre",
    });
    await change(
      "Harbor",
      0,
      [
        { put: { id: "facts", show: "facts", items: [open({ where: { waiting: true } })] }, in: "header" },
        {
          put: {
            id: "numbers",
            show: "facts",
            items: [open({ label: "Asked", where: { waiting: true } }), open({ label: "All of them" })],
          },
          in: "footer",
        },
        { put: { id: "choice", show: "pick", of: "issues", field: "waiting" }, in: "left" },
        list("asked", { title: "Asked", where: { waiting: true } }),
        list("said", { title: "Everything", fields: ["title", "waiting"], group: "waiting" }),
      ],
      { asked: "All of it" },
    );
    const mine = (await see("/p/Harbor", owner)).html;
    expect(blocks(mine, "centre")).toEqual(["ask", "work", "next", "asked", "said"]);
    expect(read(mine, "header")).toContain("Waiting for you 1");
    expect(read(mine, "centre")).toContain("Next up 2 ");

    const { html } = await see("/p/Harbor", guest);
    expect(blocks(html, "left")).toEqual(["changed"]);
    expect(blocks(html, "centre")).toEqual(["work", "next", "said"]);
    expect(read(html, "centre"), "it is among the others").toMatch(/Next up 3 .*Everything 3 /);
    expect(read(html, "footer")).toBe("All of them 3");
    for (const path of ["/p/Harbor", "/p/Harbor?plain", "/p/Harbor/issues"]) {
      const as = await see(path, guest);
      for (const word of ["Waiting", "waiting", "Asked", "Hemp"])
        expect(as.html, `${path}: ${word}`).not.toContain(word);
      for (const waiting of [true, false])
        expect(await centre(`${path}${path.includes("?") ? "&" : "?"}issues.waiting=${waiting}`), path).toBe(
          await centre(path),
        );
    }
  });

  it("is led from another spelling of a name only to what they see, and it takes no longer where they do not", async (t) => {
    await page("Almanac", "Tides");
    await env.DB.prepare("update artifacts set restriction = 'view' where project = 'Almanac'").run();
    expect((await see("/p/almanac", owner)).to).toBe("/p/Almanac");
    expect((await see("/p/harbor/issues?q=pier", guest)).to).toBe("/p/Harbor/issues?q=pier");
    const calls = t.mock.method(D1.prototype, "batch");
    const asked = [];
    for (const name of ["almanac", "Almanac", "vault", "Vault", "nowhere"]) {
      calls.mock.resetCalls();
      expect(await see(`/p/${name}`, guest), name).toMatchObject({ status: 404, to: null });
      asked.push(calls.mock.callCount());
    }
    expect(new Set(asked).size, `${asked}`).toBe(1);
  });

  it("reads the same in a project without anything for them, whether something is kept from them or not", async () => {
    await json("POST", "/api/v1/issues/trackers", { project: "Shed", key: "SHE" });
    await json("POST", "/api/v1/issues/trackers", { project: "Shop", key: "SHO" });
    await page("Shop", "Prices");
    await env.DB.prepare("update artifacts set restriction = 'view' where project = 'Shop'").run();
    await change("Shop", 0, [{ put: { id: "prices", show: "list", of: "pages" }, in: "centre" }], { asked: "Do that" });
    const words = async (path: string) =>
      wordsOf((await see(path, guest)).html.split('<header class="head">')[1]!).replaceAll(/Shed|Shop/g, "It");
    expect(await words("/p/Shed")).toContain("Issues 0 Nothing here yet");
    for (const inside of ["", "?plain", "/issues", "/pages"])
      expect(await words(`/p/Shop${inside}`), inside).toBe(await words(`/p/Shed${inside}`));
    const pulse = async (project: string) => (await see(`/p/${project}/pulse`, guest)).html;
    expect(await pulse("Shop"), "nor do they hear of the front").toBe(await pulse("Shed"));
  });

  it("knows a project by the sign and colour that it has everywhere, also where it has nothing for them", async () => {
    await change("Shop", 1, [{ look: { sign: "book", colour: "plum" } }], { asked: "Make it a book" });
    const tile = async (path: string) => partOf((await see(path, guest)).html, 'href="/p/Shop"').split("</a>")[0]!;
    expect(await tile("/p/Harbor")).toMatch(/--h:328[^>]*><svg/);
    for (const path of ["/p/Shop", "/p/Shop/issues"]) expect(await tile(path), path).toMatch(/--h:328[^>]*><svg/);
  });
});
