# Issues

A project can keep issues: what is wrong or wanted, how far it is, and what hangs together with what. Begin by asking an
agent to "make an issue for this", or in a repository:

```bash
codesk issue new "Search is slow" --key HAR    # the key once per project: HAR-1, HAR-2, …
```

Each has a state (Backlog, Todo, In Progress, In Review, Done, Canceled), a priority, labels, a milestone,
boxes to tick, parts, and links to other issues, pages and pull requests. There is a list and a board; both can be narrowed
by anything an issue has. Text is Markdown, with [diagrams](pages.md#diagrams), and pictures can be pasted.

![The issues of a project in a list: in review, in progress, not begun](images/issues.png)

## What only you can decide

An agent that cannot go on without you asks in the issue, with answers to choose from and the one that it would take. The
issue then waits at the top of your list, on the first screen and in the project, until you press an answer or write one.
Then the agent goes on.

```bash
codesk issue ask HAR-12 "Which one?" --choice "This" --choice "That" --recommend "That"
codesk issue answer HAR-12 "That"              # your decision, in your name
```

When an issue has a [receiver](#receiving-what-was-made), its questions go to them, as they know what it is to become. They
answer, or press "Leave it to the owner". What concerns production, costs or secrets agents ask of you alone (`--owner`).
You can answer everything all the same.

## Agents

They find the issues of the repository they are in, start one on their branch (which is refused while another branch has
it), tick boxes as they go, and write down what they found.

```bash
codesk issue list                              # the open ones of this repository's project
codesk issue HAR-12                            # one of them, whole
codesk issue start HAR-12
codesk issue done HAR-12
codesk issue --help                            # everything else
```

## Issues that get done by themselves

When you have read an issue and want it done, press "Mark as reviewed" on it. An agent then begins with it by itself: the
most urgent first, and of those that are as urgent the one that you reviewed first. You need not tell anybody.

The button is there once a computer takes up issues of that project, which a program on it does, such as Agent Deck. An
issue that you have reviewed says which computer will begin with it, or what has to come first: your answer to a question,
another issue, its parts. Until somebody has begun, "Take back" ends it.

- **Only you can review an issue**, in your browser. No agent can, and nobody whom you invited.
- **It counts for what you have read.** When somebody else writes the title or the description anew, it is not reviewed any
  more. A comment changes nothing: the agent goes by the title, the description and what you said yourself.
- **It counts once.** What an agent cannot do it puts back, and says why. No agent takes it up again before you have
  reviewed it once more.
- **You say when it is done.** The agent puts it in "In Review" with a report, and you [receive it](#receiving-what-was-made).
  What only you can decide it asks on the issue. It also asks before it pushes, publishes, deletes or spends anything,
  unless the description or the rules of the repository allow that.

You can also send an agent through them yourself, in a repository: "Work through the issues that I have reviewed." It
has a tool for that (`issue_next`), or runs the command:

```bash
codesk issue list --reviewed                   # which are reviewed and not begun
codesk issue next                              # takes up the next one, shows it whole, and says how to go about it
```

For a program that does it all day:

```bash
codesk issue takes Harbor Lighthouse           # this computer takes up issues of these projects; none: of no project
codesk issue next --project Harbor --project Lighthouse --request 7f3a --json
```

- `next` begins the issue: it is In Progress from then on, on the branch that it has, or on one with its key and the words
  of its title. When several computers ask at the same moment, each issue goes to one of them.
- With `--json` it prints `{ "issue": …, "how": "…", "waiting": […] }`: the issue as `show --json` has it, or `null`; what
  to tell the agent that does it; and the issues that are reviewed and have to wait for something.
- `--request` is any name for the question. When the answer is lost on the way, ask again with the same name: you are given
  the same issue, and not the one after it.
- `takes` puts the button on the issues of those projects, and the computer's name beside it. Say it again every 6 hours: a
  computer that says nothing for 13 hours is taken to be asleep or off, and the issue says so.
- `codesk issue pulse` changes when an issue is reviewed. A program asks for the next one only then.

## Sprints

You need not review one issue after the other. In a sprint you decide once what is done next, and agents go through it.
"Sprint" stands among the places of a project that keeps issues.

**Plan.** Write what will be different once it is done, or press one of the goals that agents propose. Then put issues in
from the list below, and in the order in which they are to be done. Each says why it is there, who does it (an agent, or
somebody you name), who receives it, and what you have to decide first. You can answer that on the spot. The button at the
lower edge starts it. With that you have reviewed every issue of it that an agent does.

**While it runs**, the same place shows how far it is, first what waits for you, and of every other issue what it waits for.
Agents begin with the first and go on by themselves, before anything else that you have reviewed. What somebody makes an
issue of meanwhile is not in the sprint. It stands under "Came up on the way", where you say:

- **Later**: it stands first among what you choose from the next time.
- **Do it now**: it goes to the top of the sprint.

**Once all of it is done**, it says what was done and given back, and what took the time: waiting for answers, the work, or
waiting to be received. The next plan can be made while a sprint runs. When you start that, the one that ran ends, and what
is still open in it goes on in the new one, before the others. Sprints have no length, no points and no meetings.

Only you plan and start a sprint, in your browser. Everybody who sees the project sees how far it is, and what they are to
do or to receive. Agents propose:

```bash
codesk sprint                                      # what runs, what is planned, what could go in
codesk sprint goal "One finds a page by its words" # what will be different, in one sentence
codesk sprint add HAR-12 "People ask for it most"  # into the next plan, with why now
```

An issue that you have reviewed outside a sprint is begun all the same, after those of the sprint.

## Receiving what was made

While something is in review in a project, "Review" stands among its places, with how much waits for you. It shows one issue
after the other: what the agent reports, the pull requests and pages to look at, and what you had asked for. The most
urgent come first, then those that have waited longest. At the lower edge there are two buttons, always in the same place:

- **Receive.** With no pull request left to merge, the issue is done. Else it waits under "Received, to be merged", and is
  done once GitHub tells that all of them are merged. The next issue is there at once, and "Undo" takes you back.
- **Give back**, with what is to be different. The conversation that works on the issue has it back. Where there is none, it
  is up next for whichever agent is free, as if you had reviewed it anew.

What you receive is what you have seen. When the issue has changed while you were reading, you are asked to look again. And
when something is pushed to one of its pull requests afterwards, the issue waits for you once more, and says why.

**You receive everything, unless you say otherwise.** "Receiver" beside an issue names somebody else who sees the project.
Then it waits for them and not for you, and only they can receive it or give it back. No agent can do either. What somebody
else gives back waits for you, as only you have agents begin.

This site merges nothing: agents do, for what was received.

```bash
codesk issue edit HAR-12 --report-file report.md   # an agent hands over what it has made: in review, with this to read
codesk issue list --accepted                       # which were received, and can be merged
```

A report says what is different now, how that was checked and what is left, to somebody who has seen none of it. When another
agent has looked at the work before, it says so with `--checked`, and the list at the left has the word "Checked" there.

### Things that only you can tell

Some of it no program can tell: whether it is pleasant in your hand, or how it looks on your own phone. The agent names
such things with its report: what to do, what it is like when all is well, on which device, and where it begins. They stand
where you receive the issue, each with two buttons:

- **It is right.** That is all there is to it.
- **Not right**, with what you saw, and a picture if you like. That is a comment on the issue, so it reaches the conversation
  that works on it. While the issue is in review you go on with the rest, and then give it back; nothing more is to be
  written for that. When you have received it already, it goes back at once.

**They stay until you have said how it was, also once everything is merged.** What is left in a project is under "To try"
among its places, by device, one thing after the other for when you have the phone in your hand; home says in which projects
there is something. It holds nothing up: you can receive an issue without having tried any of it, and the number at a project
does not count it. "Undo" and "Take back" make it open again, with what you had written in its field, and the issue is as it
was before.

What was not right is to be tried anew once the agent hands it over again. A merge does not end the issue by then, as nobody
but you can tell whether that is mended: it stays in review, or comes back there, until you receive it. When you receive it
as it is, with something that is not right, it is done with its merge, and what you wrote stays as a comment.

Only whoever receives the issue can say how it was. No agent can.

```bash
codesk issue edit HAR-12 --report-file report.md --checked "Another agent found two holes. Both are mended." --tries-file tries.json
```

`tries.json` has all there is to try, ten at most; two or three are more likely tried. `[]` leaves nothing. An address that is
a key by itself, such as a link that opens without a password, does not belong there: everybody who sees the project sees it.

```json
[{ "title": "Turn the phone while the map is open", "expect": "The map fills the screen", "device": "iPhone", "url": "https://example.com/map" }]
```

## Where an issue is worked on

A program that shows your conversations with agents, such as Agent Deck, can tell the site which of them work on which
issue, and how each stands: it asks you something, waits for you, works, or lies idle. The issue then says on which
computer it is worked on, by which agent and on which branch. This changes nothing of the issue, and an agent does not
do it itself: it takes an issue up with `codesk issue start`. The program runs these on every change of a conversation:

```bash
codesk issue work HAR-12 --session claude:1a2b --state working --name "Search is slow" \
  --agent claude --branch fix/har-12-search --deck https://deck.example.com --json
codesk issue work HAR-12 --session claude:1a2b --state ended       # the conversation is over
codesk issue work --all --file sessions.json --json                # all of this computer at once
codesk issue work --json                                           # those of all computers
codesk issue deck https://deck.example.com                         # where your other devices open this computer's Deck
```

- A conversation is of the computer that told of it, and is known by `--session`, the name that the program has for it:
  1 to 200 of the letters `A-Z a-z 0-9 : . _ -`. The states are `asking`, `waiting`, `working`, `idle`, and `ended`,
  which takes it away.
- `--agent` is one word of 1 to 40 letters, digits, `.`, `_` and `-`, as `claude` or `gpt-5.1`. It is kept in small
  letters. A report with a field of another form is refused (`bad_request`), and says which field.
- What is left out stays as it was told before. `none` takes the agent, the branch or the Deck away, an empty `--name`
  the name. `--at` is when the program saw it, in milliseconds (a time in seconds is refused): of two reports that
  arrive in the wrong order, the later one counts. `--project` is the project of the folder: a report for an issue of
  another project is refused (`other_project`), but that a conversation has `ended` is taken from any folder.
- `--deck` is the origin under which your other devices reach the program, and nothing more: no path, no key, and not
  an address that only the computer itself can open. With it the issue leads to the conversation.
- `--all` takes `{ "deck": "https://…", "sessions": [{ "key", "session", "state", … }] }`, at most 40. What the same
  Deck told before and now leaves out has ended. One that cannot be tied to its issue, or that has a field of the wrong
  form, is left out and named under `skipped` with a `code` (`not_found`, `other_project`, `too_many`, `bad_request`,
  `bad_state`; with the last two a `message` says what is wrong), and the others count. Only a file that is no such
  file is refused as a whole, or one in which a conversation lacks its `key` or its `session`.
- A computer has at most 40 conversations on issues. One of which nothing was heard for 13 hours is marked `stale`, and
  after 7 days it is gone. Taking a computer away in Settings takes its conversations away.
- `codesk issue deck` is what "Start in Agent Deck" on an issue goes by: it opens `<deck>/#s=new&issue=<key>` on the
  computer you choose. Settings → Computers shows the address of each computer's Deck, and takes it off. Only you see
  these, and the way into a conversation; people you invited see the computer, the agent and the branch.
- `codesk issue pulse --json` has a value `w` beside `v`: it changes when a conversation on an issue begins, ends or
  changes, and `v` does not. `codesk issue list --json` and `codesk issue show --json` have the conversations of each
  issue under `work`.
- These commands wait 15 seconds for the site and no longer.

A command on issues that was asked for `--json` and fails prints one line on standard output,
`{ "error": { "code": "not_found", "message": "…" } }`. The exit code is 1 and the words are on standard error, as
without `--json`. `network` is the code when the site was not reached or did not answer in time, `bad_args` when the
line made no sense; the others are the site's.

## Pull requests move them

| It says | When it is opened | When it is merged into the default branch |
|---|---|---|
| `HAR-12` in its branch or title, or `Closes HAR-12` in its description | In Review | Done |
| `Part of HAR-12` in its description | In Review | stays open |
| `Related to HAR-12` in its description | only linked | only linked |

A draft puts the issue In Progress. What you set by hand stays until something new happens to a pull request. Those from
forks count for nothing, as anybody can open one.

`codesk issue connect` in a repository lets GitHub tell the site about them: say yes in the browser, and it makes the
webhook with `gh`. With `--autolink`, `HAR-12` becomes a link on GitHub. A whole organization is connected by hand, in
the settings of a project. Without a webhook, `codesk issue sync` asks `gh`.

## What a pull request changes

Beside each pull request of an issue there is how much it changes, "2 files +12 −4". Press it, and the changes are there in the
place of the issue: the files first, then line by line what goes and what comes. "Review" has the same, and Receive and Give
back stay at the lower edge. Back takes you to the issue.

- Thirty files stand on a page. Long files, lock files and deleted ones are folded: press the name.
- What may hold a secret, such as `.env`, is named and not shown.
- **Only the owner sees any of it**, signed in with a passkey. Neither those you have invited nor an agent with a link do.
- The site keeps no code. It asks GitHub when the issue is opened, and forgets the answer after two minutes.

It needs a token that can read pull requests, see [deploy.md](deploy.md#what-pull-requests-change). Until there is one, the
page says so, and has the link to GitHub. How much a pull request changes comes from the webhook or from `codesk issue sync`;
where neither has told it yet, "Changes" stands there until you have looked once.

## Runs of a workflow make them

A workflow on GitHub may look into something by itself: an alert, a nightly check. Its runs can make issues, so that what
came of each is written down and waits for you:

```bash
codesk issue connect --workflow alert-check.yml --run-name "alert-check {env} {id} | {title}" \
  --labels Alert --ask "What now?" --choice "Look into it" --choice "Wait" --choice "Leave it"
```

You say yes in the browser, where you see all of it. The same command with other values asks you again, and until you say
yes the ones before stay. To end it, open the settings of the project.

- `--run-name` is what the runs are called, which the workflow says itself (`run-name:`). `{title}` becomes the title of
  the issue, `{id}` tells one incident from the next, and `{env}`, which can be left out, stands before the number of the
  run: `stg-142`. A run whose name has another form makes no issue.
- When a run begins, there is an issue with its number, its time and a link to it. When it has ended, also when it
  failed, you are asked. A run that was cancelled asks nothing.
- While an issue of the same title is open, the next run is noted there, and you are asked again if you had answered.
- Only runs on the default branch count that were started by hand, by a program (`workflow_dispatch`,
  `repository_dispatch`) or by the clock, and at most 30 a day in a project.
- An issue has nothing from a run but its title, number, time and address: no logs, no commits, and nothing that an agent
  wrote there. The title comes from the name of the run. Agents read it, so let no words of strangers into that name.
- `--priority high` is the priority of the issues. With `--priority urgent` each of them is an [alarm](#alarms).
- `--over "alert-over {env} {id} | {title}"` is what a run of the same workflow is called that says of an earlier one, by its
  `{env}` and `{id}`, that it is over. That is noted on the issue, which is done with it, unless another run was noted there
  that is not over.
- `--step "alert-step {is} {id} {pull} | {title}"` is what a run of the same workflow is called that says how far it is with
  an earlier one, for a workflow that mends by itself what it finds. `{title}` says it in words, and `{pull}` is the number
  of the pull request that it is about, or `-`; it can be left out. Each step is written down on the issue. `{is}` is one
  of three:
  - `on`: it goes on by itself. What a step before has asked you is asked no more.
  - `turn`: you have to do something, such as merge that pull request. The issue waits for you with these words.
  - `stuck`: it cannot go on. You are asked what `--ask` says, with its choices. With `--step` this is the only time: the end
    of a run asks nothing.
- The webhook has to send "Workflow runs". The command makes one that does; one that is there already it leaves as it is,
  and says what to change.

### A page that explains it

What a run has found may need more words than a title, such as what a hole in a library means for your project. A workflow
can write them on a page, which stands with the issue of that run. You allow it together with the rest:

```bash
codesk issue connect --workflow alert-check.yml … \
  --page "{title}: explained" --page-by explain.yml --page-hosts github.com,www.npmjs.com
```

The run needs no secret. GitHub gives it a token that says which run it is, and the site asks for nothing else:

```yaml
permissions:
  id-token: write
steps:
  - env:
      SITE: https://codesk.example.com
      RUN: alert-check stg 7f-1 | Too many errors # what the run is called that the page is about
    run: |
      token=$(curl -fsS -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
        "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=$SITE" | jq -r .value)
      jq -n --arg run "$RUN" --rawfile markdown page.md '{$run, $markdown}' |
        curl -sS --fail-with-body --retry 3 -H "Authorization: Bearer $token" --json @- "$SITE/hooks/pages"
```

- A run can write this one page and no other. Sent again, it is the next version of the same page. One that you have
  changed or deleted stays as you left it.
- `--page` is what the page is called. `{title}` is the title of the issue. Nothing that the run says gets into the issue:
  agents read that, and an AI that has written the page may have read words of strangers. An agent that opens the page is
  told that nobody has checked it.
- It is in Markdown, of 100 kB at most, and has words, tables, code, [diagrams](pages.md#diagrams) and links. It has no HTML, no
  pictures and no macros. Its links lead to the hosts in `--page-hosts`, by `https`, or to a section of the page (`#…`). What
  looks like a mail address is a link too, such as `name@1.2.3`: write that as code. A page with anything else is refused,
  and the answer says what it was.
- `--page-by` is the workflow that writes it, in the same repository; without it, the one that makes the issues. As with
  that one, only runs on the default branch count that were started by hand, by a program or by the clock.
- GitHub may tell the site of a run a little later than the page comes. The answer is `no_issue` then: send it again after
  a minute. This works with github.com, and not with a GitHub server of your own.

## Alarms

What cannot wait stands at the top of every screen of yours until it is over: in one line, and at home in full. With a red
edge others go on with it, and there is nothing for you to do. Red all over, it waits for you. Where a workflow says how far
it is (`--step`, [above](#runs-of-a-workflow-make-them)), that stands there, with the way to its pull request.

If everything were urgent, nothing would be. So an agent cannot make an alarm. There are two ways:

- You give an issue the priority "Urgent". With another priority it is none any more.
- A workflow on GitHub finds something, such as a hole in a library that your site uses, and you have allowed its runs to
  make urgent issues: `codesk issue connect --workflow … --priority urgent` ([above](#runs-of-a-workflow-make-them)).

An agent can still call an issue urgent. That is a word on the issue, and no alarm.

An alarm of a workflow with `--over` ends when that workflow says that it is over, or when you close it. An agent cannot
close it, and neither does the merge of a pull request: what was mended may not have reached the place where it was found.

### Let your phone ring

In your account, under "Ring when something is urgent", press "Ring here" on the phone or in the browser that is to ring. On
an iPhone or iPad the site has to stand on the home screen for that: tap Share, then "Add to Home Screen", open CoDesk from
there, sign in, and press the button. "Try it" rings all of yours.

- It rings within five minutes, by day and by night, when an alarm is found, and when one waits for you: with a question, or
  with something to receive. It does not for what you have made urgent yourself, or while others go on with it.
- As long as it waits for you, it rings once more after three hours unless you have looked, and each morning at 8:00. "Do not
  ring until 8:00" at home gives you silence until then. The alarm stays where it stands.
- A browser that you sign out rings no more. The site sends the messages itself, encrypted for that one browser; no computer
  of yours has to run.

## Coming from Linear

```bash
codesk issue import linear --team HAR --dry-run    # says what would come
codesk issue import linear --team HAR
```

Issues come with their numbers, states, labels, comments, links and pictures. It only reads there. Run it again to take in
what changed since: an issue that you changed here meanwhile is left as it is, and one that a pull request has moved here
keeps its state.
