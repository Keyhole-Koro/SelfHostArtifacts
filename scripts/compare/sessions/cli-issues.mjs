// Issues from the command line, by one who works in a repository: they are made, listed, read, begun and changed.

import { Terminal } from "../commands.mjs";
import { PICTURE, PUBLIC } from "../site.mjs";

export default async function issues(open, version) {
  const site = open(PUBLIC);
  const at = new Terminal(site, version, "work-laptop");
  await at.pair(await site.owner("Alex Kim"));
  at.repository("harbor");
  at.write({
    "harbor/crane.png": PICTURE,
    "harbor/crane.md": "The crane\n\n![It](crane.png) and again ![it](./crane.png)\n",
  });

  // The project keeps no issues, until somebody begins.
  await at.runAll(`
    issue
    issue projects
    issue pulse
    issue 1
    issue new Find oil
    issue new "Find oil" --key HRB --body "For the lantern.\\n\\n- [ ] ask the ferry\\n- [x] look in the shed" --priority high --labels oil,winter
    issue milestone Winter --due 2027-12-01 --body "Before it is dark"
    issue new --title "The crane" --body-file crane.md --picture crane.png --picture ./crane.png --state backlog --json`);
  await at.run("issue new Grease it --body-file - --parent HRB-2 --add-label oil --label grease", {
    input: "Every *week*.\n",
  });
  await at.runAll(`
    issue new "Red or green?" --ask "Which light\\ncomes first?" --choice Red --choice Green
    issue new All of it --milestone winter --blocks HRB-1 --blocked-by HRB-2 --related HRB-3 --related HRB-4 --link https://example.com/oil --branch hrb-5-all --priority urgent --state in_progress`);

  // What is there.
  await at.runAll(`
    issue
    issue list --json --limit 1
    issue list crane --state backlog,todo --label oil --labels winter
    issue list --milestone Winter --parent 2 --since 2027-03-01T09:10:00Z
    issue ls --all --project harbor
    issue list --everywhere
    issue HRB-1
    issue view hrb-5
    issue read https://pages.example.com/issues/HRB-4 --all
    issue 2 --pictures
    issue 2 --json
    issue 99
    issue projects
    issue projects --json`);

  // Work begins, on a branch or on none, and goes on.
  await at.run("issue start 1");
  at.git("checkout", "-b", "hrb-1-oil");
  await at.runAll(`
    issue start HRB-1
    issue start HRB-1 --branch another
    issue start HRB-1 --branch another --take --priority low
    issue start 2 --branch none --json
    issue edit HRB-1 --title "Find more oil" --check ferry --uncheck shed --add-label ferry --add-label night --remove-label winter
    issue edit HRB-1 --parent HRB-2 --milestone Winter --blocks HRB-3 --link https://example.com/a --link https://example.com/b
    issue edit HRB-1 --parent none --milestone none --branch none --unlink HRB-3 --unlink-url https://example.com/a
    issue update HRB-1 --labels "" --body-file crane.md --picture crane.png --state todo --json
    issue edit HRB-3 --ask "Is it enough?" --choice Yes --choice No
    issue done 3
    issue close HRB-3 --state canceled --json
    issue done HRB-5 --duplicate-of HRB-1`);
  await site.noteTables("at the end");
}
