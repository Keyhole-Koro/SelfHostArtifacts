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
- A reader of a public page who follows a link to another page of the site is told that this is not public, and whom to
  ask, in place of a bare screen for signing in. Whether there is a page behind the link, they do not learn.
- In a PDF, Ctrl (Cmd on a Mac) with the wheel, with plus, minus and 0, and two fingers on a trackpad make the PDF
  larger and smaller, not the whole site. The wheel zooms around the place that the pointer is on.
- Before you are in, the first key does the one thing that the screen is for: Enter signs in or shows a secret, and the
  name on an invite is typed at once.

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
- Links from other sites open the page, not the screen for signing in. A link to a heading of a page or to a comment
  ends there, also when you have to sign in on the way.
- After signing in, Back leads to where you were before, not to the screen for signing in again. That screen leads on by
  itself when you are signed in already.
- The screen "Signed out" stays what it is when the browser loads it anew. Signing in from there no longer ends at
  "Nothing here".
- After adding a milestone or a member in a project's settings, or a person to those who see a page, the form is empty
  and the keys are in its first field again: the next one is typed at once.
- "To a new project", under Move in a page's details, opens in sight with the keys in its field. It opened below the
  edge of the window, and one had to look for the field.
- A new invite link, and the QR code that signs a phone in, are still there when the browser loads the screen anew or
  comes back to it, as a phone does by itself when you return from the app where you paste the link. Only the browser
  that made it sees it, and only until it is used, cancelled or over; then the screen says so and makes a new one.
  Before, the screen became "Nothing here" and the invite link could not be seen again.
- After making a public link, a new one, or an invite link, the keys are on Copy: Enter copies it. The line in a page's
  details in which you changed something (who sees it, the public link, moving) is still open when the screen is
  loaded anew.
- "Mark all as read" says how many notifications it marked, and Undo in that line makes them unread again.
- A PDF is read with the keys as soon as it is open: Page Down, Space, the arrows, Home and End scroll it, also after a
  press on its bar. Before, they did nothing until one had clicked on a sheet.
- A PDF is at the same lines, and as large, when the screen is loaded anew and on the way back from another screen:
  in a paper beside a page, on a phone, and in a tab of its own. Before, it was at the page of its link again, fitted
  to the width. A paper that was closed opens at the page of its link.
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
