import { describe, expect, it } from "@artifact/testing";
import {
  browserGet,
  browserPost,
  createDevice,
  ORIGIN,
  publish,
  sessionCookie,
  signedFetch,
} from "./support/helpers.ts";
import { SELF } from "./support/runtime.ts";

type Who = { cookie: string; csrf: string; userId: string };

function json(path: string, who: Who, method: string, body?: unknown): Promise<Response> {
  return SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie: who.cookie, origin: ORIGIN, "content-type": "application/json", "x-csrf": who.csrf },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
}

async function newPage(who: Who, project: string, title: string): Promise<string> {
  const res = await browserPost("/new", who.cookie, { csrf: who.csrf, project, title });
  return /\/a\/([0-9a-z]{16})\/edit$/.exec(res.headers.get("location") ?? "")![1]!;
}

const read = async (id: string) =>
  (await signedFetch(await createDevice(), "GET", `/api/v1/artifacts/${id}/files/index.md`)).text();
const now = async (id: string) =>
  (await signedFetch(await createDevice(), "GET", `/api/v1/artifacts/${id}`)).json() as Promise<{
    title: string;
    version: number;
  }>;

describe("editing together", () => {
  it("shows who else has the editor open, in the editor and beside the page", async () => {
    const owner = await sessionCookie("root");
    const sam = await sessionCookie("viewer");
    await browserPost("/projects/Together/members", owner.cookie, {
      csrf: owner.csrf,
      user: sam.userId,
      role: "editor",
    });
    const id = await newPage(owner, "Together", "Plan");
    expect((await json(`/a/${id}/presence`, owner, "POST", {})).status).toBe(200);
    const forSam = (await (await json(`/a/${id}/presence`, sam, "POST", {})).json()) as {
      editing: string[];
      version: number;
    };
    expect(forSam).toMatchObject({ editing: ["Owner"], version: 1 });
    const screen = async () => (await browserGet(`/a/${id}`, sam.cookie)).text();
    const pulse = async () => (await browserGet(`/a/${id}/pulse?project=Together`, sam.cookie)).json();
    expect(await screen()).toContain("Owner editing now");
    const during = await pulse();
    await json(`/a/${id}/presence`, owner, "DELETE");
    // A page that stays open hears that something is new, and then no longer says it.
    expect(await pulse()).not.toEqual(during);
    expect(await screen()).not.toContain("editing now");
    // Someone who may not change the page cannot say they edit it.
    const reader = await sessionCookie("viewer");
    expect((await json(`/a/${id}/presence`, reader, "POST", {})).status).toBe(403);
  });

  it("merges a save into what was saved meanwhile, and marks the lines both changed", async () => {
    const owner = await sessionCookie("root");
    const id = await newPage(owner, "Merging", "Notes");
    const start = "# Notes\n\nfirst line\n\nmiddle line\n\nlast line\n";
    expect(
      (await json(`/a/${id}/edit`, owner, "POST", { base_version: 1, title: "Notes", markdown: start })).status,
    ).toBe(200);
    // Two people opened v2; one saves v3, then the other saves a change to another line.
    await json(`/a/${id}/edit`, owner, "POST", {
      base_version: 2,
      title: "Notes",
      markdown: start.replace("first line", "FIRST line"),
    });
    const clean = await json(`/a/${id}/edit`, owner, "POST", {
      base_version: 2,
      title: "Notes",
      markdown: start.replace("last line", "LAST line"),
      merge: true,
    });
    expect(clean.status).toBe(200);
    // The answer carries the text as saved, for a page being filled in to go on from, and says where the editor leads.
    expect(await clean.json()).toEqual({
      version: 4,
      merged: true,
      markdown: "# Notes\n\nFIRST line\n\nmiddle line\n\nLAST line\n",
      to: `/a/${id}?did=${owner.tag}.joined`,
    });
    expect(await read(id)).toBe("# Notes\n\nFIRST line\n\nmiddle line\n\nLAST line\n");
    // Without asking for a merge, a stale save is refused as before.
    expect(
      (await json(`/a/${id}/edit`, owner, "POST", { base_version: 2, title: "Notes", markdown: start })).status,
    ).toBe(409);
    // Both change the middle line: nothing is saved, and the merge comes back with both marked.
    await json(`/a/${id}/edit`, owner, "POST", {
      base_version: 4,
      title: "Notes",
      markdown: (await read(id)).replace("middle line", "theirs"),
    });
    const clash = await json(`/a/${id}/edit`, owner, "POST", {
      base_version: 4,
      title: "Notes",
      markdown: (await read(id)).replace("theirs", "mine").replace("FIRST", "First"),
      merge: true,
    });
    expect(clash.status).toBe(409);
    const body = (await clash.json()) as { merged: string; conflicts: number; current_version: number; by: string };
    expect(body).toMatchObject({ conflicts: 1, current_version: 5, by: "Owner" });
    expect(body.merged).toContain("<<<<<<< your text\nmine\n=======\ntheirs\n>>>>>>> v5 by Owner");
    // Saving the marks as they are is refused; resolved, it saves.
    expect(
      (
        await json(`/a/${id}/edit`, owner, "POST", {
          base_version: 5,
          title: "Notes",
          markdown: body.merged,
          merge: true,
        })
      ).status,
    ).toBe(400);
    const resolved = body.merged.replace(/<<<<<<< your text\nmine\n=======\ntheirs\n>>>>>>> v5 by Owner/, "both");
    expect(
      (await json(`/a/${id}/edit`, owner, "POST", { base_version: 5, title: "Notes", markdown: resolved, merge: true }))
        .status,
    ).toBe(200);
  });

  it("keeps a title given meanwhile, unless whoever saves gives another", async () => {
    const owner = await sessionCookie("root");
    const id = await newPage(owner, "Titles", "First name");
    const text = "- [ ] one\n\nmiddle\n\nlast\n";
    await json(`/a/${id}/edit`, owner, "POST", { base_version: 1, markdown: text });
    expect(await now(id)).toMatchObject({ title: "First name", version: 2 });
    // An agent gives the page a new name; what was opened before that is saved then, and merged.
    await publish(
      await createDevice(),
      { "index.md": text.replace("last", "LAST") },
      { id, title: "Second name", entry: "index.md" },
    );
    expect(
      (
        await json(`/a/${id}/edit`, owner, "POST", {
          base_version: 2,
          markdown: text.replace("middle", "MIDDLE"),
          merge: true,
        })
      ).status,
    ).toBe(200);
    expect(await now(id)).toMatchObject({ title: "Second name", version: 4 });
    // Filling in never changes it, also from a page that was open since before titles were left out.
    expect(
      (
        await json(`/a/${id}/edit`, owner, "POST", {
          base_version: 2,
          title: "First name",
          markdown: text.replace("[ ]", "[x]"),
          merge: true,
          autosave: true,
        })
      ).status,
    ).toBe(200);
    expect(await now(id)).toMatchObject({ title: "Second name", version: 5 });
    expect(await read(id)).toBe("- [x] one\n\nMIDDLE\n\nLAST\n");
    expect(
      (
        await json(`/a/${id}/edit`, owner, "POST", {
          base_version: 2,
          title: "Third name",
          markdown: text,
          merge: true,
        })
      ).status,
    ).toBe(200);
    expect(await now(id)).toMatchObject({ title: "Third name", version: 6 });
  });

  it("refuses what a page has no place for, since it became HTML or Markdown meanwhile", async () => {
    const owner = await sessionCookie("root");
    const agent = await createDevice("agent");
    const id = await newPage(owner, "Kinds", "Form");
    await publish(agent, { "index.html": "<h1>Now HTML</h1>" }, { id, title: "Form" });
    const filled = await json(`/a/${id}/edit`, owner, "POST", {
      base_version: 1,
      markdown: "- [x] one\n",
      merge: true,
      autosave: true,
    });
    // What the line under the page tells: the version it is behind, and whose it is.
    const error = "This page has become another one meanwhile, so what you wrote has no place in it.";
    expect([filled.status, await filled.json()]).toEqual([409, { error, current_version: 2, by: "agent" }]);
    await publish(agent, { "index.md": "Markdown again\n" }, { id, title: "Form", entry: "index.md" });
    const source = await json(`/a/${id}/edit`, owner, "POST", {
      base_version: 2,
      files: { "index.html": "<h1>Changed</h1>" },
      merge: true,
    });
    expect([source.status, await source.json()]).toEqual([409, { error, current_version: 3, by: "agent" }]);
    expect(await now(id)).toMatchObject({ version: 3 });
  });

  it("makes no version of a save that changes nothing", async () => {
    const owner = await sessionCookie("root");
    const device = await createDevice();
    const id = await newPage(owner, "Same", "Same");
    const same = await json(`/a/${id}/edit`, owner, "POST", {
      base_version: 1,
      title: "Same",
      markdown: await read(id),
      merge: true,
    });
    // It leads back to the page, which has nothing to say about it.
    expect([same.status, await same.json()]).toEqual([200, { version: 1, merged: false, to: `/a/${id}` }]);
    // Two people made the same change: the second one has it already.
    await json(`/a/${id}/edit`, owner, "POST", { base_version: 1, markdown: "# Same\n\nboth\n" });
    const second = await json(`/a/${id}/edit`, owner, "POST", {
      base_version: 1,
      markdown: "# Same\n\nboth\n",
      merge: true,
    });
    expect([second.status, await second.json()]).toEqual([
      200,
      { version: 2, merged: true, markdown: "# Same\n\nboth\n", to: `/a/${id}` },
    ]);
    expect(await now(id)).toMatchObject({ version: 2 });
    const html = (await publish(device, { "index.html": "<p>x</p>" }, { title: "Source" })).body.id;
    for (const files of [{}, { "index.html": "<p>x</p>" }]) {
      const res = await json(`/a/${html}/edit`, owner, "POST", { base_version: 1, files, merge: true });
      expect([res.status, await res.json()]).toEqual([200, { version: 1, merged: false, to: `/a/${html}` }]);
    }
    // A new title alone is a change.
    expect(
      await (
        await json(`/a/${html}/edit`, owner, "POST", { base_version: 1, title: "Named", files: {}, merge: true })
      ).json(),
    ).toEqual({ version: 2, merged: false, to: `/a/${html}?did=${owner.tag}.saved` });
  });

  it("takes the conflict marks that are a page's own text for text", async () => {
    const owner = await sessionCookie("root");
    // One shows git's marks, the other those of a merge here.
    for (const [mine, theirs] of [
      ["HEAD", "feature"],
      ["your text", "v6 by Sam"],
    ]) {
      const text = `- [ ] read\n\n<<<<<<< ${mine}\na\n=======\nb\n>>>>>>> ${theirs}\n`;
      const id = await newPage(owner, "Marks", "On conflicts");
      await json(`/a/${id}/edit`, owner, "POST", { base_version: 1, markdown: text });
      const ticked = await json(`/a/${id}/edit`, owner, "POST", {
        base_version: 2,
        markdown: text.replace("[ ]", "[x]"),
        merge: true,
        autosave: true,
      });
      expect([ticked.status, await ticked.json()]).toEqual([200, { version: 3, merged: false }]);
      const html = (
        await publish(await createDevice(), { "index.html": `<pre>\n${text}</pre>` }, { title: "On conflicts" })
      ).body.id;
      const res = await json(`/a/${html}/edit`, owner, "POST", {
        base_version: 1,
        files: { "index.html": `<pre>\n${text}</pre>\n<p>More</p>` },
        merge: true,
      });
      expect(res.status).toBe(200);
    }
  });
});
