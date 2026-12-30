/**
 * The command, the site and the owner together: a program on a computer takes up what the owner has reviewed, and its agent
 * goes by what the command has told it.
 */
import type { IssueDetail, IssueNextResponse } from "@codesk/shared";
import { afterAll, beforeAll, describe, expect, it } from "@codesk/testing";
import { type Computer, computer } from "./support/computer.ts";
import { sessionCookie } from "./support/helpers.ts";
import { hiddenIn, see, send } from "./support/project.ts";
import { serve } from "./support/runtime.ts";

type Next = IssueNextResponse & { how: string | null };

let close: () => void;
let laptop: Computer;
let owner: Awaited<ReturnType<typeof sessionCookie>>;
beforeAll(async () => {
  close = await serve();
  owner = await sessionCookie("root");
  laptop = await computer("laptop", owner.userId);
});
afterAll(() => close());

async function json<T>(...args: string[]): Promise<T> {
  const { code, stdout, stderr } = await laptop.run(["issue", ...args, "--json"]);
  if (code) throw new Error(`codesk issue ${args.join(" ")}: ${stderr}`);
  return JSON.parse(stdout) as T;
}

describe("an agent that works by itself", () => {
  it("is given what the owner has reviewed, asks them, puts back what it cannot do, and says when it is done", async () => {
    const body = "It squeaks.\n\n- [ ] Oil the chain\n- [ ] Grease the wheel";
    await json("new", "Mend the crane", "--project", "Harbor", "--key", "HAR", "--body", body);
    const form = async () => hiddenIn((await see("/issues/HAR-1", owner)).html, "/issues/HAR-1/reviewed");
    const review = async () => send("/issues/HAR-1/reviewed", await form(), owner);
    const next = (request: string) => json<Next>("next", "--project", "harbor", "--request", request);
    const read = () => json<IssueDetail>("show", "HAR-1");

    expect(await json("takes", "Harbor")).toEqual({ computer: "laptop", projects: ["Harbor"] });
    expect(await next("1")).toEqual({ issue: null, how: null, waiting: [] });
    await review();
    const { issue, how } = await next("2");
    expect(issue).toMatchObject({ key: "HAR-1", state: "in_progress", branch: "har-1-mend-the-crane" });
    expect((await next("2")).issue?.key).toBe("HAR-1");

    // It does as it was told, word for word.
    const told = [...how!.matchAll(/codesk issue (\w+) HAR-1 (.*?)(?=\. )/g)].map(([, verb, rest]) => [
      verb!,
      "HAR-1",
      ...rest!.split(" ").map((word) => word.replace(/^"…"$/, "Oil")),
    ]);
    expect(told.map(([verb]) => verb)).toEqual(["ask", "edit", "edit"]);
    // The two choices of the example have to be two, and so do the boxes.
    const two = (args: string[], option: string) =>
      args.map((word, n) => (n === args.lastIndexOf(option) + 1 ? "Grease" : word));
    const [ask, finish, putBack] = told;
    await json(...putBack!);
    expect(await read()).toMatchObject({ state: "todo", reviewed_at: null });
    expect((await next("3")).issue).toBeNull();

    await review();
    expect((await next("4")).issue?.key).toBe("HAR-1");
    await json(...two(ask!, "--choice"));
    expect((await read()).questions).toMatchObject([{ body: "Oil", choices: ["Oil", "Grease"], recommended: "Oil" }]);
    await json(...two(finish!, "--check"));
    expect(await read()).toMatchObject({ state: "in_review", boxes: { done: 2, total: 2 } });
  });
});
