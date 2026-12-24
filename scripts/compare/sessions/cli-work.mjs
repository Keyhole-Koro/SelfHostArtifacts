// Issues that come from elsewhere: what gh tells of a repository's pull requests, and a team's issues at Linear.

import { Terminal } from "../commands.mjs";
import { PICTURE, PUBLIC } from "../site.mjs";

export default async function work(open, version) {
  const site = open(PUBLIC);
  const alex = await site.owner("Alex Kim");
  const at = new Terminal(site, version, "work-laptop");
  await at.pair(alex);
  at.repository("harbor");
  await at.runAll(`
    issue new Find oil --key HRB
    issue new Clean the glass
    issue new Cut the wick`);
  await connect(site, alex, at);
  await sync(at);
  await linear(at);
  await site.noteTables("at the end");
}

/** GitHub is to tell the site of a repository's pull requests, once the owner has said yes. */
async function connect(site, alex, at) {
  const about = (viewerPermission, nameWithOwner = "my-org/harbor") =>
    JSON.stringify({ nameWithOwner, viewerPermission });
  const command = "issue connect --no-browser";
  await at.run(command); // gh is not signed in
  at.says["gh repo view"] = about("WRITE");
  await at.run(command);
  at.says["gh repo view"] = about("ADMIN");
  at.says["gh api repos/my-org/harbor/hooks"] = "[]";
  at.says["gh api repos/my-org/harbor/hooks --method POST"] = "{}";
  await at.run(`${command} --project Lantern`);
  at.has();
  await at.run(command);
  at.has("gh", "xdg-open");

  // The owner says no, nothing, and yes. GitHub then says hello, or does not.
  let id;
  const decide = (decision) => [
    "POST /api/v1/issues/hooks",
    (hook) => {
      id = hook.id;
      return alex.post(`/issues/settings/hook/${decision}`, { id });
    },
  ];
  const nothing = ["GET /api/v1/issues/hooks", () => {}];
  const hello = ["GET /api/v1/issues/hooks", () => site.gitHub(id, "ping", { zen: "Keep it simple." })];
  await at.run(command, { meanwhile: [decide("delete")] });
  await at.run(command);
  await at.run("issue connect", {
    env: { ARTIFACT_BROWSER: "" },
    opens: "xdg-open",
    meanwhile: [decide("approve"), nothing, hello],
  });
  await at.run(`${command} --repo my-org/harbor --project harbor --json`);

  // It is there already: at GitHub too, switched off, and with an old one beside it.
  const hook = (number, url, active = true) => ({ id: number, active, config: { url } });
  const hooks = [
    hook(1, `${site.origin}/hooks/github/${id}`, false),
    hook(2, `${site.origin}/hooks/github/0123456789abcdef`),
    hook(3, "https://example.com/"),
  ];
  at.says["gh api repos/my-org/harbor/hooks?per_page=100"] = JSON.stringify(hooks);
  at.says["gh api repos/my-org/harbor/autolinks"] = "[]";
  at.says["gh api repos/my-org/harbor/autolinks --method POST"] = "{}";
  await at.run(`${command} --autolink`);
  at.says["gh api repos/my-org/harbor/autolinks"] = JSON.stringify([
    { key_prefix: "HRB-", url_template: "https://example.com/<num>" },
  ]);
  await at.run(`${command} --autolink --json`);
  at.says["gh repo view"] = about("ADMIN", "my-org/other");
  at.says["gh api repos/my-org/other/hooks"] = "[]";
  await at.run(`${command} --repo my-org/other --project harbor`, { meanwhile: [decide("approve")] });
  at.says["gh api"] = { err: "HTTP 403: Resource not accessible\n", code: 1 };
  await at.run(command);
}

/** The latest pull requests, for a repository that is not connected. */
async function sync(at) {
  const time = (day) => `2027-02-${day}T08:00:00Z`;
  const pull = (number, title, more) => ({
    url: `https://github.com/my-org/harbor/pull/${number}`,
    title,
    body: "",
    headRefName: `work-${number}`,
    baseRefName: "main",
    state: "OPEN",
    isDraft: false,
    isCrossRepository: false,
    createdAt: time(10 + number),
    mergedAt: null,
    closedAt: null,
    updatedAt: time(10 + number),
    author: { login: "robin" },
    ...more,
  });
  const merged = { state: "MERGED", mergedAt: time(27), closedAt: time(27), updatedAt: time(27) };
  at.says["gh repo view"] = JSON.stringify({ nameWithOwner: "my-org/harbor", defaultBranchRef: { name: "main" } });
  at.says["gh pr list"] = "[]";
  await at.run("issue sync --repo my-org/harbor --limit 3");
  at.says["gh pr list"] = JSON.stringify([
    pull(7, "Nothing of an issue"),
    pull(6, "From a fork, HRB-3", { isCrossRepository: true }),
    pull(5, "Wick", { headRefName: "robin/hrb-3-wick", isDraft: true }),
    pull(4, "Given up", { body: "Fixes HRB-3", state: "CLOSED", closedAt: time(20), author: undefined }),
    pull(3, "The glass (HRB-2)"),
    pull(2, "Into another branch", { body: "Closes HRB-2", baseRefName: "next", ...merged }),
    pull(1, "Oil", { body: "Closes HRB-1", ...merged }),
  ]);
  await at.runAll(`
    issue sync
    issue sync --json --limit 100`);
}

/** A team's issues come over from Linear, and once more after they have changed there and here. */
async function linear(at) {
  const page = (nodes, endCursor) => ({
    nodes,
    pageInfo: { hasNextPage: endCursor !== undefined, endCursor: endCursor ?? null },
  });
  const at1 = (day) => `2026-11-${day}T10:00:00.000Z`;
  const comment = (id, body, more) => ({
    id,
    body,
    quotedText: null,
    createdAt: at1(12),
    editedAt: null,
    parent: null,
    user: { name: "Sam Lee" },
    botActor: null,
    externalUser: null,
    ...more,
  });
  const issue = (number, title, type, more) => ({
    id: `issue-${number}`,
    number,
    title,
    description: null,
    priority: 0,
    dueDate: null,
    estimate: null,
    trashed: null,
    createdAt: at1(10),
    updatedAt: at1(11),
    startedAt: null,
    completedAt: null,
    canceledAt: null,
    state: { name: type, type },
    labels: page([]),
    creator: { name: "Alex Kim" },
    botActor: null,
    assignee: null,
    parent: null,
    project: null,
    comments: page([]),
    attachments: page([]),
    relations: page([]),
    ...more,
  });
  const team = { key: "LAN" };
  const text = [
    "See [LAN-2](https://linear.app/my-org/issue/LAN-2/glass), https://linear.app/my-org/issue/LAN-3/wick#comment-1, [it](https://linear.app/my-org/issue/OTH-1/other)",
    "and <https://linear.app/my-org/project/winter-0123>.",
    "![The crane](https://uploads.linear.app/a/crane.png) [a letter](https://uploads.linear.app/a/letter.pdf) https://uploads.linear.app/a/gone.png.",
    "[my-org/harbor#5](https://linear.app/my-org/review/wick-0123456789ab) and https://linear.app/my-org/review/wick-0123456789ab",
    "`https://linear.app/my-org/issue/LAN-2/glass`",
  ].join("\n");
  const pull = {
    url: "https://github.com/my-org/lantern/pull/5/files",
    title: "Wick",
    metadata: { title: "Wick", status: "open", branch: "robin/wick", linkKind: "closes" },
  };
  const there = {
    issues: [
      issue(1, "Find oil", "started", {
        description: text,
        priority: 2,
        dueDate: "2027-01-31",
        estimate: 3,
        startedAt: at1(11),
        state: { name: "In Review", type: "started" },
        labels: page([{ name: "oil, and more" }, { name: "Decide" }]),
        assignee: { name: "Sam Lee" },
        project: { id: "winter" },
      }),
      issue(2, "Clean the glass", "completed", {
        completedAt: at1(20),
        parent: { id: "issue-1", team },
        relations: page([
          { type: "blocks", relatedIssue: { id: "issue-3", team } },
          { type: "similar", relatedIssue: { id: "issue-1", team } },
        ]),
      }),
      issue(3, "Cut the wick", "started", {
        creator: null,
        botActor: { name: "A bot" },
        attachments: page(
          [
            pull,
            { url: "https://example.com/wick", title: "Wicks", metadata: null },
            { url: "mailto:sam@example.com", title: "Sam", metadata: null },
          ],
          "more",
        ),
      }),
      issue(4, "Thrown away", "canceled", { trashed: true }),
      issue(6, "The same as the first", "duplicate", {
        canceledAt: at1(21),
        relations: page([{ type: "duplicate", relatedIssue: { id: "issue-1", team } }]),
      }),
      issue(7, " ", "triage", { parent: { id: "elsewhere", team: { key: "OTH" } } }),
    ],
    comments: [
      comment("comment-1", "Where is it?", { createdAt: at1(12) }),
      comment("comment-2", "In the shed", {
        createdAt: at1(13),
        parent: { id: "comment-1" },
        quotedText: "Where\nis it?",
        editedAt: at1(14),
        user: null,
        externalUser: { name: "Robin Fox" },
      }),
    ],
    projects: [
      {
        id: "winter",
        name: "  Winter  work ",
        description: "Before it is dark",
        content: "See LAN-1",
        targetDate: "2027-12-01",
        createdAt: at1(9),
        completedAt: null,
        canceledAt: null,
      },
      {
        id: "empty",
        name: "Nothing in it",
        description: null,
        content: null,
        targetDate: null,
        createdAt: at1(9),
        completedAt: null,
        canceledAt: null,
      },
    ],
  };
  there.issues[0].comments = page([there.comments[0]], "more");
  let busy = 2;
  at.elsewhere = (request, body) => {
    const { hostname, pathname } = new URL(request.url);
    if (hostname === "uploads.linear.app") {
      if (pathname.endsWith("gone.png")) return new Response("Gone", { status: 404 });
      return new Response(pathname.endsWith(".png") ? PICTURE : "%PDF-1.4\n");
    }
    if (hostname !== "api.linear.app") return undefined;
    if (request.headers.get("authorization") !== "the key")
      return Response.json({ errors: [{ message: "Not signed in" }] }, { status: 401 });
    if (busy-- > 0)
      return Response.json({ errors: [{ message: "Too much", extensions: { code: "RATELIMITED" } }] }, { status: 400 });
    const { query, variables } = JSON.parse(body);
    const data = () => {
      if (query.includes("teams("))
        return {
          teams: page([
            { id: "team-1", key: "LAN" },
            { id: "team-2", key: "OTH" },
          ]),
        };
      if (query.includes("history("))
        return {
          issue: {
            history: page([
              { createdAt: at1(15), addedLabels: [{ name: "Decide" }] },
              { createdAt: at1(16), addedLabels: null },
            ]),
          },
        };
      if (query.includes("comments(first: 100")) return { issue: { comments: page([there.comments[1]]) } };
      if (query.includes("attachments(first: 100"))
        return {
          issue: {
            attachments: page([
              { url: "https://github.com/my-org/lantern/commit/0123456789", title: "Wick", metadata: {} },
            ]),
          },
        };
      if (query.includes("projects(")) return { team: { projects: page(there.projects) } };
      return { issues: variables.after ? page(there.issues.slice(3)) : page(there.issues.slice(0, 3), "next") };
    };
    return Response.json({ data: data() });
  };

  const command = "issue import linear --team lan --project Lantern";
  await at.run("issue import linear");
  await at.run("issue import trello --team LAN");
  await at.run(command); // no key
  at.has("linear");
  at.says["linear auth token"] = "the wrong key\n";
  await at.run(command);
  at.says["linear auth token"] = "the key\n";
  await at.run("issue import linear --team XYZ");
  await at.run(`${command} --waiting-label Nothing`);
  await at.run(`${command} --waiting-label Decide --dry-run`);
  await at.run(`${command} --waiting-label Decide`, { env: { LINEAR_API_KEY: "the key" } });
  await at.runAll(`
    issue LAN-1
    issue LAN-3 --json
    issue edit LAN-1 --title "Changed here"`);
  there.issues[1].title = "Clean the glass well";
  there.issues[0].title = "Changed there";
  await at.run(`${command} --json`);
  await at.run(`${command} --force`);
  await at.run("issue import linear --team lan --project harbor"); // whose issues have another key
}
