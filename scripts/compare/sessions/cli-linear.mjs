// Issues that come over from Linear, which the session plays: those of a usual team, once more after they have changed
// there and here, and those of a team in which everything is odd.

import { Terminal } from "../commands.mjs";
import { MB, PICTURE, PUBLIC } from "../site.mjs";

export default async function linear(open, version) {
  const site = open(PUBLIC);
  const at = new Terminal(site, version, "work-laptop");
  await at.pair(await site.owner("Alex Kim"));
  at.repository("harbor");
  await at.run("issue new Find oil --key HRB");
  await usual(at);
  await odd(at);
  await site.noteTables("at the end");
}

// --- What Linear says ---

const day = (n) => `2026-11-${n}T10:00:00.000Z`;
const page = (nodes, endCursor = null) => ({ nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } });

const comment = (id, body, more) => ({
  id,
  body,
  quotedText: null,
  createdAt: day(12),
  editedAt: null,
  parent: null,
  user: { name: "Sam Lee" },
  botActor: null,
  externalUser: null,
  ...more,
});

/** `rest` has what does not come along with the issue but is to be asked for: { comments: [], history: [] }. */
const issue = (key, title, type, { rest, ...more } = {}) => ({
  id: `issue ${key}`,
  number: Number(key.split("-")[1]),
  title,
  description: null,
  priority: 0,
  dueDate: null,
  estimate: null,
  trashed: null,
  createdAt: day(10),
  updatedAt: day(11),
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
  ...Object.fromEntries(
    ["comments", "attachments", "relations"].map((what) => [what, page([], rest?.[what] && "the rest")]),
  ),
  ...more,
  rest,
});

const project = (id, name, more) => ({
  id,
  name,
  description: null,
  content: null,
  targetDate: null,
  createdAt: day(9),
  completedAt: null,
  canceledAt: null,
  ...more,
});

/** Another issue, as one names it. */
const other = (key) => ({ id: `issue ${key}`, team: { key: key.split("-")[0] } });
const relation = (type, key) => ({ type, relatedIssue: other(key) });
const names = (...all) => page(all.map((name) => ({ name })));

/** Linear with these teams, { LAN: { issues, projects } }, and what it keeps for them. At first it has too much to do. */
function linearWith(teams, files) {
  let busy = 2;
  return (request, body) => {
    const { hostname, pathname } = new URL(request.url);
    if (hostname === "uploads.linear.app") return files[pathname]?.() ?? new Response("Gone", { status: 404 });
    if (hostname !== "api.linear.app") return undefined;
    if (request.headers.get("authorization") !== "the key")
      return Response.json({ errors: [{ message: "Not signed in" }] }, { status: 401 });
    if (busy-- > 0)
      return Response.json({ errors: [{ message: "Too much", extensions: { code: "RATELIMITED" } }] }, { status: 400 });

    const { query, variables } = JSON.parse(body);
    const { id, after } = variables;
    const issues = Object.values(teams).flatMap((team) => team.issues);
    const newest = teams[id]?.issues.toReversed(); // they come first
    const [, rest] = /\b(comments|attachments|relations|history)\(first: 100/.exec(query) ?? [];
    let data;
    if (query.includes("teams(")) data = { teams: page(Object.keys(teams).map((key) => ({ id: key, key }))) };
    else if (rest) data = { issue: { [rest]: page(issues.find((it) => it.id === id).rest?.[rest] ?? []) } };
    else if (query.includes("projects(")) data = { team: { projects: page(teams[id].projects) } };
    else data = { issues: after ? page(newest.slice(3)) : page(newest.slice(0, 3), "the rest") };
    return Response.json({ data });
  };
}

const picture = () => new Response(PICTURE);

// --- The teams ---

async function usual(at) {
  const text = [
    "See [LAN-2](https://linear.app/my-org/issue/LAN-2/glass), https://linear.app/my-org/issue/LAN-3/wick#comment-1, [it](https://linear.app/my-org/issue/OTH-1/other)",
    "and <https://linear.app/my-org/project/winter-0123>, <https://linear.app/my-org/issue/LAN-2>, [lan-2](https://linear.app/my-org/issue/LAN-2)",
    "![The crane](https://uploads.linear.app/a/crane.png) [a letter](https://uploads.linear.app/a/letter.pdf) https://uploads.linear.app/a/gone.png.",
    "[my-org/harbor#5](https://linear.app/my-org/review/wick-0123456789ab) and https://linear.app/my-org/review/wick-0123456789ab",
    "`https://linear.app/my-org/issue/LAN-2/glass`",
  ].join("\n");
  const pull = {
    url: "https://github.com/my-org/lantern/pull/5/files",
    title: "Wick",
    metadata: { title: "Wick", status: "open", branch: "robin/wick", linkKind: "closes" },
  };
  const issues = [
    issue("LAN-1", "Find oil", "started", {
      description: text,
      priority: 2,
      dueDate: "2027-01-31",
      estimate: 3,
      startedAt: day(11),
      state: { name: "In Review", type: "started" },
      labels: names("oil, and more", "Decide"),
      assignee: { name: "Sam Lee" },
      project: { id: "winter" },
      comments: page([comment("comment-1", "Where is it?")], "the rest"),
      rest: {
        comments: [
          comment("comment-2", "In the shed", {
            createdAt: day(13),
            parent: { id: "comment-1" },
            quotedText: "Where\nis it?",
            editedAt: day(14),
            user: null,
            externalUser: { name: "Robin Fox" },
          }),
        ],
        history: [
          { createdAt: day(15), addedLabels: [{ name: "Decide" }] },
          { createdAt: day(16), addedLabels: null },
        ],
      },
    }),
    issue("LAN-2", "Clean the glass", "completed", {
      completedAt: day(20),
      parent: other("LAN-1"),
      relations: page([relation("blocks", "LAN-3"), relation("similar", "LAN-1")]),
    }),
    issue("LAN-3", "Cut the wick", "started", {
      creator: null,
      botActor: { name: "A bot" },
      attachments: page(
        [
          pull,
          { url: "https://example.com/wick", title: "Wicks", metadata: null },
          { url: "mailto:sam@example.com", title: "Sam", metadata: null },
        ],
        "the rest",
      ),
      rest: {
        attachments: [{ url: "https://github.com/my-org/lantern/commit/0123456789", title: "Wick", metadata: {} }],
      },
    }),
    issue("LAN-4", "Thrown away", "canceled", { trashed: true }),
    issue("LAN-6", "The same as the first", "duplicate", {
      canceledAt: day(21),
      relations: page([relation("duplicate", "LAN-1")]),
    }),
    issue("LAN-7", " ", "triage", { parent: other("OTH-1") }),
  ];
  const projects = [
    project("winter", "  Winter  work ", {
      description: "Before it is dark",
      content: "See LAN-1",
      targetDate: "2027-12-01",
    }),
    project("empty", "Nothing in it", { description: " " }),
  ];
  at.elsewhere = linearWith(
    { LAN: { issues, projects }, OTH: { issues: [], projects: [] } },
    { "/a/crane.png": picture, "/a/letter.pdf": () => new Response("%PDF-1.4\n") },
  );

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
  issues[1].title = "Clean the glass well";
  issues[0].title = "Changed there";
  await at.run(`${command} --json`);
  await at.run(`${command} --force`);
  await at.run("issue import linear --team lan --project harbor"); // whose issues have another key
}

/** States with misleading names, links in odd places, nobody who wrote anything, too much of it, and a number twice. */
async function odd(at) {
  const to = "https://linear.app/my-org";
  const text = [
    `[a [new] one](${to}/issue/QUA-2/new) [the second](${to}/issue/QUA-2) [${to}/issue/QUA-3 (see there)](${to}/issue/QUA-3/x)`,
    `[${to}/issue/OTH-1 and more](${to}/issue/QUA-3) ${to}/issue/QUA-3/wick/%zz [elsewhere](https://example.com/quay) [my-org/quay](${to}/review/unknown-0123456789ab)`,
    "[a [new] picture](https://uploads.linear.app/b/1.png) https://uploads.linear.app/b/1.png, https://uploads.linear.app/b/large.png",
    "![No picture](https://uploads.linear.app/b/words.png)",
    `~~~\n${to}/issue/QUA-2\n~~~`,
  ].join("\n");
  const pull = (number, metadata, title = `Pull ${number}`) => ({
    url: `https://github.com/my-org/quay/pull/${number}`,
    title,
    metadata,
  });
  const issues = [
    issue("QUA-1", "Its number is taken here", "started"),
    issue("QUA-2", "Done, in a state with the name of an open one", "completed", {
      state: { name: "In Review", type: "completed" },
      description: text,
      labels: names("Decide"),
      rest: { relations: [relation("related", "QUA-3")] },
    }),
    issue("QUA-3", "Begun, in a state with the name of a closed one", "started", {
      state: { name: "Done", type: "started" },
      priority: 7,
      creator: null,
      attachments: page([
        pull(1, { status: "merged" }),
        pull(2, { status: "closed" }),
        pull(3, { draft: true, branch: "robin/three" }),
        pull(4, { status: "draft", branch: 5 }),
        pull(5, null, ""),
      ]),
    }),
    issue("QUA-4", "x".repeat(1200), "started", {
      state: { name: "Is being reviewed", type: "started" },
      description: "Long. ".repeat(20_000),
      labels: names(
        "Decide",
        " ",
        "wood",
        "wood",
        "x".repeat(50),
        ...Array.from({ length: 21 }, (_, n) => `label ${n}`),
      ),
      project: { id: "built" },
    }),
    issue("QUA-5", "In a state that nobody knows", "asleep", {
      comments: page([
        comment("odd-1", "By a bot", { user: null, botActor: { name: "A bot" } }),
        comment("odd-2", "By nobody", { user: null, createdAt: day(11) }),
        comment("odd-3", " "),
        comment("odd-1", "There twice"),
      ]),
      project: { id: "built" },
    }),
  ];
  const projects = [project("built", "The quay", { targetDate: "soon", completedAt: day(20) })];
  const files = {
    "/b/1.png": picture,
    "/b/large.png": () => new Response(PICTURE, { headers: { "content-length": `${16 * MB}` } }),
    "/b/words.png": () => new Response("Words"),
  };
  at.elsewhere = linearWith({ QUA: { issues, projects } }, files);
  await at.run("issue new Here before --key QUA --project Quay");
  await at.run("issue import linear --team lan"); // there is only one
  const command = "issue import linear --team qua --project Quay --waiting-label Decide";
  await at.run(command);
  // The site does not name all of them.
  for (const more of [false, true]) {
    const fewer = ({ issues, ...rest }) => Response.json({ ...rest, issues: issues.slice(2), more });
    await at.run(command, { meanwhile: [["GET /api/v1/issues", fewer]] });
  }
  await at.run("issue list --all --project Quay --json");
  await at.run("issue QUA-2");

  at.elsewhere = () => new Response("Broken", { status: 503 });
  await at.run("issue import linear --team qua --project Quay");
  at.folder = at.home;
  await at.run("issue import linear --team qua"); // into which project?
}
