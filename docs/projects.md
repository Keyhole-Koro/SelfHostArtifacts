# Projects

A project is a name that pages and issues share. It needs no setting up: a page goes into the project of the git repository
that the agent works in, or into the one that `--project` names. All projects stand at the left edge of every screen; the
first screen shows what waits for you, how far each project is, and the latest pages.

Inside a project the pages form a tree. Put a page under another when publishing (`--parent`), in its **Details**, or with
`rolltop move`.

## Its front

What a project shows first fits what is in it, without anybody setting it:

| It has | It shows |
|---|---|
| Issues | What waits for your decision, and the work in hand |
| Pages to read | The next one, the tree at the left, the pages before and after it below |
| Pages that came one by one over days | The latest, and the others by month |

To have something else there, tell an agent ("I want the open questions of the design on top"), move the blocks yourself,
or leave a wish under **Change this screen**: the next agent that works in the project hears of it.

- What you ask for is there at once.
- An agent's own idea waits for your yes, beside the screen as it is. Only one small addition a week may come by itself; it
  is marked as new, and one button takes it away.
- A link to a site that is new to the project waits for you in the browser, even when you asked for it.
- Every change can be taken back, one by one, and you can return to the screen of an earlier day.

A front is made of blocks that the site draws: what is asked of you, lists of issues and pages, a board, numbers, a page.
Agents choose and arrange them; they cannot put code into the site. The full lists of issues and pages are always one press
away, whatever the front shows.

## Its settings

**What it is about**, which agents read before they work in it. **Who sees it**: everybody you invited, or its members
only; editors among them may change its pages and move them. Its issues, milestones and repositories are there too, see
[issues.md](issues.md).

## Design instructions

Agents make pages by a skill that comes with the command. To have pages your way, write how: language and tone, colours,
what to draw, what to leave out. **Settings → How pages look** has the instructions for all pages, the settings of a
project those for its own, which go before them. Agents read them before they write (`rolltop design` shows what they
get).

They are ordinary pages with the label `design-instructions`. Only you can change them, and one that somebody else saved
last is not followed.
