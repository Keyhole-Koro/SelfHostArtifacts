# How the code is laid out

For whoever changes it, a person or an agent. What the site does and why is in [design.md](design.md) (Japanese).

## Where things are

`packages/worker/src` has a folder for each thing that the site keeps. All that belongs to the thing is in it: its SQL,
its rules, what the API and the pages answer, its words, and what the daily cleanup does with it.

| Folder | What is in it |
|---|---|
| `accounts/` | People, their passkeys and sessions, invites, paired devices |
| `access/` | Who may see and change what |
| `projects/` | Projects and their members |
| `fronts/` | What stands on the screen of a project, and how its owner and agents change that |
| `alarms/` | What cannot wait: which issues are alarms, how they stand on the owner's screens, and how a phone rings for them |
| `home/` | The first screen: the news, what waits for the owner, the projects, the latest pages |
| `site/` | Lists of the whole site, what every screen has around it that is about no project, and the site as an app on a phone |
| `settings/` | The settings: the list of them, the trash and the log. What belongs to one thing is in the folder of that |
| `pages/` | Pages, their versions and their tree, comments, labels, activity, search |
| `render/` | What the frame of a page shows: Markdown, macros, diagrams, PDF files, and `/c/…`, which serves it |
| `issues/` | Issues, what GitHub tells about them, the import from Linear |
| `vault/` | The vault |
| `secrets/` | Secrets handed over by a link |
| `ui/` | What all our own pages share |
| `core/` | Tools that know nothing of the folders above |
| `index.ts` | Which address leads where, and the headers for each kind of answer |
| `cron.ts` | The daily cleanup. `index.ts` tells it from what runs every five minutes (`alarms/ring.ts`) |

## Inside a folder

`secrets/` is the smallest one, and the example for the others:

- `store.ts` is SQL and nothing else: a function for each question and each change. In the larger folders other files have
  SQL too: those named after what they ask or keep (`pages/lists.ts`, `issues/labels.ts`), and a screen, for a question
  that nobody else has. What two of them need is a function or a named piece in one place.
- `secrets.ts`, named after the thing, has the rules: what is allowed, what is checked first, what the audit log is told.
  It takes a `Work` (below) and knows neither Hono nor the form of the answer.
- `api.ts` answers agents, `screen.ts` and `settings.ts` answer people. They read the request, ask the rules and put the
  result into an answer.
- `words.ts` is what people read.
- `secret.browser.ts` is what runs in the browser.

Where there are many of them, `api/` and `screens/` have a file for each, as in `pages/` and `issues/`.

### Three that are large

**`pages/`**: `store.ts` reads and writes pages and versions, `pages.ts` says whether somebody may open one or change it,
and `lists.ts` lists them. A new version is made in `publish.ts`, whether an agent, a build (`publish-set.ts`) or somebody
in the browser (`editing.ts`) sends it; `changes.ts` has what changes without one.

| Folder | What is in it |
|---|---|
| `screens/` | `page.ts` is the screen of a page, and the `page-….ts` beside it are its parts; `edit.ts` that on which one writes; `public.ts` that behind a public link |
| `script/` | What runs on the screen of a page: it opens the page in its frame, and has comments, fields and the place in it |
| `papers/` | What opens beside the page or on it: `state.ts` says what is open, `layout.ts` and `paper-in-paper.ts` where it goes, `desk.browser.ts` puts it there |
| `editor/` | `editor.browser.ts` keeps what is written and saves it, `text/` writes in Markdown and `code/` in the files of an HTML page |

What runs in the frame, beside the page's own scripts, is in `render/`.

**`issues/`**: every change goes through `writing.ts`, which plans it from the issue as it was read and writes it in one
batch. `changes.ts`, `comments.ts` and `questions.ts` say what is changed, `links.ts`, `refs.ts` and `milestones.ts` what an
issue has to do with other things. `rows.ts` has what the queries share. `lists.ts` and `summaries.ts` read many issues,
`detail.ts` all of one, and `pane.ts` the one that is open beside a list. `reviewed.ts` is about the issues that the owner
has reviewed, and which of them an agent takes up next, `receiving.ts` about who receives what was made, and `whose.ts`
about whom an issue waits for: whoever counts or lists what waits asks there. `trackers.ts` is about the projects that keep
issues and their keys, `hooks.ts`, `webhook.ts`, `pulls.ts`, `run-rules.ts`, `runs.ts` and `run-pages.ts` about GitHub.
`diffs.ts` reads there what a pull request changes, and `diff-part.ts` draws it.

**`sprints/`**: `sprints.ts` has the rules (what goes into a plan, the start, what comes up on the way), `store.ts` which
sprint is planned, runs or is over, and `rows.ts` and `times.ts` what the screens read. The screens are `plan.ts`, `run.ts` and
`look-back.ts`. An issue is in one sprint at most, and that stands on the issue. The start goes through no function of
`issues/`: it changes all issues of the plan in one batch, or none.

**`fronts/`**: a front is what stands first on the screen of a project. Its `shape` is JSON: which blocks are in which region
(header, left, centre, right, footer). Both words, and what a block can be, are in `packages/shared/src/front.ts`. A `step`
changes a shape. A change is one or more of them, and one that an agent has thought of is an `idea`: it waits for the owner's
yes, unless it only adds a little.

| File | What it means |
|---|---|
| `standard.ts` | The three shapes with which a project begins: `work`, `read` and `log` |
| `shape.ts`, `steps.ts`, `check.ts` | Compare shapes; change one; say what is wrong with one |
| `fronts.ts`, `owner.ts`, `agents.ts` | The front that is in force; what its owner does to it; what agents do |
| `consent.ts`, `ideas.ts`, `waiting.ts` | When an idea counts without being asked about; what it is about; what only the owner sees |
| `spot.ts` | Where the reader is, read from the address: what is picked, opened, compared or arranged |
| `around.ts` | What every screen of a project asks the database for: the project, its front, the other projects |
| `view.ts` | The front as this screen shows it: as it is, as it was, or as an idea would make it |
| `kinds.ts`, `blocks/`, `lists/` | How issues and pages are narrowed and sorted; what each kind of block asks and draws; the full lists |
| `scene.ts` | What a block is told when it is drawn: for whom, in which region, what is open |
| `regions.ts`, `screen.ts` | Draw the blocks of a region; put the regions, the rail and the header together |
| `screens.ts`, `inside.ts` | The screen of a front; that of a page or an issue, with the front around it |
| `arranging.ts`, `panel.ts`, `done.ts` | Move blocks; wish for something and see the history; say what was just done |
| `told.ts`, `guide.ts`, `note.ts` | For agents, who see no screen: a front in words; what they can do; what the owner wishes |
| `face.ts`, `mini.ts` | The number that says most about a project, for the list of all; a small drawing of a shape, for the history |

### One request

A request goes through three files:

```ts
// api.ts
secretsApi.put("/:id/sealed", async (c) => {
  const row = await claimedRequest(c.var.work, c.req.param("id"));
  const { envelope } = await jsonBody(c, secretSealSchema);
  await sendSecret(c.var.work, row, envelope);
  return c.json({ status: "sealed" });
});

// secrets.ts
export async function sendSecret(work: Work, row: SecretRow, envelope: SecretEnvelope): Promise<void> {
  if (!(await sealRequest(work.db, row.id, JSON.stringify(envelope), new Date().toISOString())))
    throw new Refusal(409, "not_sealed", "The request changed while sending. Check its status and try again.");
  await audit(work, "secret.seal", target(row));
}

// store.ts
export async function sealRequest(db: D1Database, id: string, ciphertext: string, now: string): Promise<boolean> {
  const changed = await run(
    db,
    sql`update secrets set sealed_at = ${now}, ciphertext = ${ciphertext}
      where id = ${id} and mode = 'request' and claimed_at is not null and sealed_at is null and ${inLife(now)}`,
  );
  return changed > 0;
}
```

## Rules

1. **What is not allowed is thrown.** `throw new Refusal(status, code, message)`, where the reason is found. `index.ts`
   answers it in the form of whoever asked: JSON for an agent or a script, text for a person. An agent reads the message
   and goes by it, so it says what to do next. What a function returns is what happened, never an answer to send.
2. **Rules take a `Work`** (`core/work.ts`): the database, the files, the settings, who does it, and `later()` for what may
   go on after the answer. So they serve the API, the pages and the cleanup alike. What only asks takes a `Reader`: the
   database and who asks.
3. **SQL is written with `` sql`…` ``** (`core/sql.ts`). A value in it is bound, never written into the text. A condition that
   more than one query needs is a named piece. D1 binds at most 100 values, so a list goes in with `among()`.
   A query that is asked elsewhere says what its rows are, `` sql<SecretRow>`…` ``: so the compiler sees when an answer is
   taken for that of another one.
4. **Who sees what is part of the query.** The condition comes from `access/access.ts`: `visibleTo(work.actor)` for the
   pages of a query, `projectVisibleTo(work.actor, column)` for what belongs to a project; `pages/lists.ts` is full of
   examples. A filter after a `limit` makes a list short for some readers, and a count tells them what they may not see.
5. **A change says in its `where` what it was made for**, and everything that belongs to it is in one `batch()`. When
   nothing was changed, something else came first: that is a 409, and nothing was written. What has to be true of other
   rows too, such as that the page above is still there, is asked in the same batch with `batchIf()`.
6. **What follows a change does not hold it up.** The feed, the watches and the search index come `later()` or in an
   `attempt()`, and their failure goes to the log. What is stored is stored.
7. **There is one way to do a thing.** When a second place needs it, it moves to where both can use it.
8. **What comes in is checked once, where it comes in**, with `jsonBody()`, `formFields()` and `checked()`
   (`core/request.ts`) and a schema. What agents send has its schema in `packages/shared`, which the command uses too.
9. **Comments say why.** What the code does, its names say. A thing has the same name everywhere, but
   for a page: up to 0.10 it was called an artifact, and it still is where older commands, kept pages and the data of a site
   ask for it by that name. Those are the tables, `/api/v1/artifacts`, the audit log, `!artifact/…` and the messages
   `artifact:…` between a page and the screen around it.

## Screens

What people see is HTML that the server has written, and it can be read and used without a script. A screen reads the
request, asks the rules for what it shows and draws that with `` html`…` `` (`ui/html.ts`), which escapes every value.

| A screen | is drawn with | as in |
|---|---|---|
| of something in a project | `inside()` (`fronts/inside.ts`); the panes of the project stand around it | `issues/screens/issue.ts`, `pages/screens/page.ts` |
| of the whole site | `siteScreen()` (`site/screen.ts`) | `pages/screens/search.ts` |
| of the settings | `settings()` (`settings/frame.ts`) | `accounts/screens/settings.ts` |
| for whoever is not inside the site | `aloneScreen()` (`ui/alone.ts`) | `accounts/screens/sign-in.ts` |

The first two take queries, and a function that draws their answers: so the thing itself and what stands around it are
asked for in one round trip.

1. **There is one way to draw a thing.** Rows, states, times and numbers are in `ui/parts.ts`, fields and lists of a form in
   `ui/forms.ts`, values, labels and lines that open in `ui/pieces.ts`, comments in `ui/comment.ts`, signs in `ui/icons.ts`.
2. **Sizes and colours have names**, in `ui/style/tokens.css`. Ink says what one can do, the hue of a project which project it
   is, and vermilion only that something waits for the reader. A sheet has one filled button at most: the centre, or a pane.
3. **All styles are one file.** `ui/style/site.css` takes the others in, so a class is a name for the whole site: look first
   whether it is taken, also by what Markdown becomes.
4. **Its words are in both languages**, in the `words.ts` beside it, made with `inLanguages()`. The browser says which one
   is read (`screen.lang`). A time is drawn with `time()` or `byDay()`: only the browser knows the clock of the reader.
5. **A form needs no script.** Its answer leads to a screen that says what was done: `addressAfter()` puts that into the
   address, `saysDone()` says it and has the button that undoes it. Only what no button brings back is asked about first
   (`sure()`). What is refused is thrown, as everywhere, and `inTheirWords()` gives it words for people.
6. **An address that was there before leads on** to where the thing is now.

A file `<name>.browser.ts` is for the browser, and comes in as text: `import script from "./<name>.browser.ts?script"`. (A
picture comes in as its bytes, with `?picture`.) It may
import others like it and what needs no zod. `ui/frame.browser.ts` is on every screen. It turns from one screen to the
next without loading a page: it fetches the HTML of the next one and changes what differs (`ui/frame/morph.browser.ts`). Hence

- a script hears what happens on the document (`on()` in `ui/dom.browser.ts`) and keeps no element of a screen for later;
- `turned` is said on the document when another screen is there, or something new on the same one;
- what an element with `data-own` holds belongs to the script that filled it, and stays;
- a diagram in a text (`ui/diagrams.browser.ts`) is a picture, and stays as long as its text does. No library from elsewhere
  runs in our own screens: hidden frames with the policy of a page draw for them (`render/diagrams.ts`). Another language is
  a name in `LANGUAGES` (`ui/diagrams.ts`) and what reads it (`READERS` in `render/diagrams/draw.browser.ts`). Our own one
  is taken apart in `render/diagrams/sketch.ts`, which says how it is written, and looks as `sketch.css` says. A kind that
  the owner has added (`pages/diagram-kinds.ts`) has a script on the site, which writes one of ours; it runs in a thread of
  its own, in the sandbox (`render/diagrams/kind.browser.ts`). Screenshots
  and the like come into a diagram when it has been drawn (`ui/diagram-pictures.browser.ts`): what draws it only hears how
  large they are;
- a list has its keys (`data-key`, or the address of a row), so that a row that has moved is still the same one;
- a link is a step in the history of the browser, unless it only changes what a step shows: one in a switch (`.seg`), one
  that closes (`data-close`) or gives up (`data-give-up`), any to the same path while something stands beside the centre,
  and one that says so itself (`data-swap`). So does a form that asks for another screen (`method="get"`) and says the
  same: the two versions that are compared. What leads to where a step was opened from, such as the answer to a form, is
  the step back. No screen counts steps for that: see 「戻る」 in [design.md](design.md). A link in what covers the
  screen on a phone, which chooses what the screen shows, names the address without the cover (`data-alone`).

A screen that stays open asks twice a minute for a few words that change when anything on it does (`fronts/pulse.ts`), and
reads the rest only then.

`browser/every-screen.ts` has a line for each screen, and looks at it on a desk, on a tablet either way up and on a
phone, in both languages, in the light and in the dark: whether it fits, can be read, and is large enough for a finger. It
draws them too, for you to look at (see [CONTRIBUTING.md](../CONTRIBUTING.md#tests)).

## The command

`packages/cli` is the command `codesk`, which is also the MCP server. Its `src` has a folder for each subject:
`pages/`, `issues/`, `fronts/`, `secrets/`, `vault/`, and `setup/` for pairing a computer and telling its agents. Beside
them is what they all use:

- `options.ts` reads a command line, and `client.ts` signs and sends a request.
- `moved.ts` goes along when the site says that it is at another host now.
- `profile.ts` keeps what the command knows on this computer. `lock.ts` lets one command at a time change it, as each reads
  all of it and writes all of it.
- `program.ts` runs other programs of this computer, such as `gcloud`, `gh` or an agent's own command, and finds them on
  Windows too.
- `agent.ts` has what the agent at the other end of an MCP server has seen so far, so that it is not told the same twice.

What can be done is a record beside the code that does it. With `operation()` (`operation.ts`) it is a command and a tool of
the MCP server at once:

```ts
// pages/delete.ts
export const remove = operation({
  name: "delete",
  command: {
    help: "  codesk delete <url>               Move to the trash (restorable for 30 days)",
    words: [1, 1],
    usage: "delete <url>",
    input: ({ words: [url] }) => ({ url }),
  },
  tool: {
    title: "Delete a page",
    description: "Move a page to the trash; …",
    input: (z) => ({ url: z.string() }),
  },
  run: async ({ url }) => …,
  text: {
    person: (r) => `Moved to the trash. Restore it at ${r.restore}`,
    agent: (r) => `Moved to the trash. It can be restored at ${r.restore}`,
  },
});
```

Where the two differ in more than what they are given and how they tell it, as in `pages/publish.ts`, there is a `command()`
and a `tool()` instead. The folder's `commands.ts` lists the records, once in the order of the help and once in that of the
tools. The help, the reading of command lines and the MCP server are made from these lists, so something new is a record and
its line there.

What goes wrong is thrown as a `CommandError`. An agent goes by its message, as with a `Refusal`, so it says what to do
next.

In `vault/`, the folder `destinations/` has a file for each kind of target that `vault push` delivers to, and `pipes/` one
for each program that `vault use --run` may hand a value to. A new one is a file like the others and its line in
`destinations/kinds.ts` or `pipes/check.ts`. A kind of target also has its form of address, in
`packages/shared/src/vault-push.ts`. A program gets a value on its standard input and nowhere else (`program.ts`), and what
it says is shown only when the value is not in it (`printed.ts`).

`packages/shared` is what the site and the command both go by. Its schemas are in files of their own (`manifest.ts`,
`issues/input.ts`, `vault-input.ts`, …), because they bring zod along, which most commands have no use for but would read at
each start; `build.mjs` stops when one does.

## Tests

A test file is about one thing, in `packages/*/test`. Most ask the site over HTTP, as an agent or a browser does, and look
at the answer: they stay as they are when the code behind the answer is rewritten. Tools, and what is hard to reach from
outside, have tests of their own. How to run them, and those in a real browser and on the real runtime, is in the
[CONTRIBUTING.md](../CONTRIBUTING.md#tests).

Before and after a change that should not be seen from outside, `pnpm compare` asks both versions the same few thousand
questions and shows every answer that differs.
