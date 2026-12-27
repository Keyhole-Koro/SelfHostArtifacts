# What changed

## 1.0.0 (not released yet)

SelfHostArtifacts is called **Rolltop** now, and most of it was built anew.

### What you have to do

First the site. It keeps its address, pages, passkeys, computers and secrets. Update it as always (`pnpm run deploy`, or a
push to `publish`); leave the names in `wrangler.toml` as they are.

Then reload the tabs that are open, on tablets and phones too: a screen of the old site may take a comment and not show it.
What you began to write in an issue is still there afterwards; in an open editor of a page, save first.

Then each computer. Close your agents, and run:

```bash
npm rm -g @keyhole-koro/artifacts        # first: both packages bring the command `artifact`
npm i -g @keyhole-koro/rolltop
rolltop setup --skip-login               # the tools and skills under their new names; the pairing stays
```

Then start your agents again. One that kept running may say that the vault's key cannot be read: the key is not lost, and
needs no replacing. If you had allowed the tools of the old name (`mcp__artifact__publish` and so on), allow those of the
new one: `mcp__rolltop__…`.

Nothing else has to change at once. `artifact` still runs the command, `ARTIFACT_…` and `artifact-set.json` are still read,
and `~/.config/artifact` stays in use where it is. Computers that you update later go on working with the new site; where it
tells them to run `rolltop`, run `artifact` there.

If you publish sets of pages and edit them in the browser: run `rolltop reindex` once, so that search finds each page of
a set by its own words again.

Only for a very large site: the update writes a row for every different file of all pages and versions, and Cloudflare's
free plan has 100,000 written rows a day. With more than some 70,000 files, update on the paid plan.

### New

- **Every project has a screen of its own**, with the projects at the left. What it shows first fits what is in it, and you
  or your agents change it: see [docs/projects.md](docs/projects.md).
- **All screens are new**, for a phone, a tablet and a desk, in light and dark, and in English and Japanese. Going from
  one to another keeps your place, and what you typed.
- **Back takes one step out of what you stepped into.** What opens beside a screen (the comments, details and versions
  of a page, an issue beside a list) is one step, however often you look and whatever you look at. Closing it, saving and
  cancelling lead back to the step before, so that Back never opens again what you have closed, and never shows the same
  screen twice.
- **A press is answered at once, where you pressed.** What you press looks pressed until its screen is there, also on a
  slow line. Pressing it again does not ask for the screen anew. A page whose text is late says "Loading…" in its place.
  The state of an issue shows what you chose at once, and a second choice made meanwhile is sent after the first.
- **A press does what you pressed.** The second press of a double click or a double tap is not taken by what the first
  one has brought to that spot. A press beside an open menu only closes the menu. What the pointer rests on stays in its
  place when the screen follows what agents do. The line with "Undo" stays while the pointer is on it. And when you are
  signed out, a change of state no longer says that what you wrote is kept.
- **The keys are where you look.** A page chosen in the left list takes the keys: Space and Page Down scroll it at
  once. So does a paper that a link has opened: Space scrolls it, and Escape closes it. Escape closes what is open (a
  menu, the panel, the paper used last) also after a click into the text of a page or of a paper. Coming back to search
  results that you had scrolled, the keys are not in the field above, out of sight. After "Got it", "Float" and "Put
  back" the keys are not lost.
- **Your place is kept.** The lines that you were reading stay where they are when a link opens a paper beside the page,
  when the paper closes, when the comments or details open beside it, and when a phone or a tablet is turned: the link
  that you pressed stays under the pointer. An older version of a page opens at the lines that you were reading, and so
  does the latest after it. A page of several files opens at the file that you were in when you come back to it or
  reload, not at its first one. (What you did inside a page, such as what you typed into its fields, is not kept: a
  page has no place of its own to keep it.)
- A link to another place of a page that is open as a paper already, or to another page of the same PDF, leads there
  in that paper. It no longer opens the page a second time.
- Papers beside a page stay wide enough to read (340 px at least). Each further paper used to make all of them
  narrower, down to 200 px. Now the ones that were used longest ago fold into tabs at the left edge when there is no
  room for one more, and a tab brings its paper back. A window under 718 px shows one thing at a time (it was 560 px).
- A page that the search has found opens at the words that were looked for, and shows them for a moment. It opened at
  its top. The excerpt under a hit shows those words where the text says them, and no longer the words around the
  address of a link that happens to have them.
- A line that opens in the details of a page ("Move", "Public link") comes into sight as a whole. Its last button was
  cut at the lower edge.
- The address of a page that is in the trash says so to the owner, with a button that brings it back: Back after
  deleting a page leads there.
- In the left list of a project, the page that is open is told apart from the row that the pointer is on: it has
  heavier letters and the darker ground, by day and by night. The two looked the same, and in the dark the row under
  the pointer was the stronger one. The same holds for what is picked there (a state, a label).
- Folding the left pane makes room to the side and moves nothing down. The places of the project (Top, Issues, Pages)
  stand beside its name in the header then; they used to come in as a line above the centre, which pushed everything
  46 px down. In a window under 1000 px they are a line under the header that stays when the left pane opens.
- In a window between 700 and 1000 px (half of a laptop's screen, an iPad upright) the left pane stays once you have
  opened it: through a choice in it, on the other screens of the project and after a reload, until you close it. It
  closed with every choice. On a phone, where it covers the screen, a choice still closes it.
- The places of a project (Top, Issues, Pages) stay at the top of the left pane while a long list goes by under them.
  After opening a page far down the list they were scrolled away, and the way to the issues began with scrolling back.
- A press on the place where you already are (Top or Issues in the lower bar of a phone, or among the places of a
  project) brings a list that you have read down back to its top. It did nothing.
- The arrow keys go from row to row in the tree of pages and in the lists of issues and pages, Home and End to the
  first and the last row. Enter opens the row and the keys stay in the list, so the next arrow goes on.
- **New editors** for Markdown and HTML. Drafts stay in the browser, a change of one word changes one word in the file, and
  the HTML editor shows which file a mistake is in.
- **What you have to decide** can have choices to press, and says which one the agent would take.
- **Comments on a passage open at the passage.** The words have a small marker; a press on them opens what is said in a
  card right there, with the field for an answer, and a sheet on a phone. Select words and press "Comment here" to begin.
  Notifications and the list of what happened lead to that card. All comments are still beside the page. Words that
  stand more than once in a page are marked where you selected them.
- Answers and undoing take the place of "Are you sure?".

### Better

- The command starts faster and brings 3 packages instead of 98.
- Mistakes are refused with what to do next. MCP tools no longer pass over an argument that they do not know.
- Publishing a folder names the files that it leaves out.
- Lists, search and feeds read far fewer rows of the database.

### Put right

- **Vault**: a computer could be let into a collection by one that was not in it itself. Look once at who reads yours
  (`rolltop vault list`); if there is a name that you do not know, take it away and change the values. A computer also
  notes the keys of the others now, and stops when the site names another one.
- **Rights**: a restricted page of a set could be read through another page of it; signing out or taking away a computer
  left things that had been begun; pages under one that went to the trash, or that an agent moved, could be open to more
  people than before.
- **Search**: a page of a set that was saved in the browser was found by the words of all pages of the set, closed ones
  too. The update takes that text out. Publish the set again, or run `rolltop reindex` once, and the page is found by
  its own.
- Markdown pages find their own pictures and files. Links to PDFs and pages work on a public link. PDFs open in older
  browsers.
- Links from other sites open the page, not the screen for signing in.
- Two people who change the same thing at the same moment no longer undo each other: publishing, moving, milestones,
  issues, notes of the command.
- An issue that a pull request closed is not opened again by importing from Linear once more.
- A secret of several lines keeps them.

### Gone

- `/a/<id>/text`, `/a/<id>/state` and other addresses that only the old screens asked for. Those that people keep lead to
  where the thing is now.

## 0.10.1 (2026-12-25)

Pages load their own files in Safari 27 again. Many corrections to merging, publishing and the vault.

## 0.10.0 (2026-12-24)

Issues, with pull requests from GitHub and an import from Linear.

Older versions: see the [tags](https://github.com/Keyhole-Koro/SelfHostArtifacts/tags).
