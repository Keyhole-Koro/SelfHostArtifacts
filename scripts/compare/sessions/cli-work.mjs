// Issues and the work on them at GitHub: a repository is connected, and what gh tells of its pull requests is taken in.

import { Terminal } from "../commands.mjs";
import { PUBLIC } from "../site.mjs";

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
  await at.run(command, { env: { ARTIFACT_BROWSER: "" }, meanwhile: [decide("delete")] });
  await at.run(command);
  await at.run("issue connect", {
    env: { ARTIFACT_BROWSER: "" },
    opens: "xdg-open",
    meanwhile: [decide("approve"), nothing, hello],
  });
  await at.run(`${command} --repo my-org/harbor --json`);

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
  await at.run(`${command} --repo my-org/other --project harbor`, {
    meanwhile: [
      ["POST /api/v1/issues/hooks", () => {}],
      ["GET /api/v1/issues/hooks", () => Response.error()],
    ],
  });
  await at.run(`${command} --repo my-org/other --project harbor`, { meanwhile: [decide("approve")] });
  at.says["gh repo view"] = about("ADMIN", "my-org/third");
  at.says["gh api repos/my-org/third/hooks"] = "[]";
  const gone = () => alex.post("/issues/settings/hook/delete", { id });
  await at.run(`${command} --repo my-org/third --project harbor`, {
    meanwhile: [decide("approve"), ["GET /api/v1/issues/hooks", gone]],
  });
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
    issue sync --json --limit 100
    issue list --all`);
}
