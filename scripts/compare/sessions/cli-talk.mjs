// What is said under issues from the command line, asked and decided, and what the issue commands do not understand.

import { Terminal } from "../commands.mjs";
import { PICTURE, PUBLIC } from "../site.mjs";

export default async function talk(open, version) {
  const site = open(PUBLIC);
  const at = new Terminal(site, version, "work-laptop");
  await at.pair(await site.owner("Alex Kim"));
  at.repository("harbor");
  at.write({ "harbor/crane.png": PICTURE });
  await at.runAll(`
    issue new Find oil --key HRB
    issue new "Red or green?" --ask "Which comes first?"`);

  await at.run("issue comment HRB-1 It is in the shed");
  const { json: said } = await at.run("issue comment HRB-1 It is behind the door --picture crane.png --json");
  await at.run("issue comment HRB-1 --body-file - --as-me", { input: "I saw it.\n" });
  await at.runAll(`
    issue comment HRB-1 --edit ${said?.id} It is before the door
    issue comment HRB-1 "Which door?" --reply-to ${said?.id}
    issue ask HRB-1 Do we need it? --choice Yes --choice "No, not now"`);
  const { json: asked } = await at.run('issue ask HRB-1 --body "How much of it?\\n\\nA litre lasts a week." --json');
  await at.runAll(`
    issue list --waiting
    issue 1
    issue answer HRB-1 Yes
    issue answer HRB-1 Two litres --question ${asked?.id}
    issue answer HRB-1 Yes --json
    issue answer HRB-1 Yes again
    issue decide HRB-2 Green
    issue comment HRB-2 The owner said red after all --settles
    issue milestone Winter --due 2027-12-01 --body "Before it is dark"
    issue milestone Winter --rename "Deep winter" --due none --closed
    issue milestone "Deep winter" --reopen --json`);

  await at.runAll(`
    issue nothing
    issue HRB-1 more
    issue HRB-1 edit
    issue HRB-1 --state done
    issue list --everywhere --project harbor
    issue list --all --state open
    issue list --limit none
    issue list --title x
    issue edit HRB-1
    issue edit HRB-1 --label oil
    issue edit HRB-1 --title a --title b
    issue edit HRB-1 --body a --body-file b
    issue edit HRB-1 --body-file nowhere
    issue new
    issue new a --title b
    issue comment HRB-1
    issue comment HRB-1 text --body text
    issue comment HRB-1 text --ask "Which?"
    issue comment HRB-1 text --as-me --settles
    issue comment HRB-1 text --edit x --settles
    issue answer HRB-1 yes --reply-to x
    issue milestone
    issue milestone Winter --closed --reopen
    issue pulse --json
    issue pulse --limit 1
    issue --nothing`);
  at.folder = at.home;
  await at.runAll(`
    issue new Where?
    issue milestone Summer`);
  await site.noteTables("at the end");
}
