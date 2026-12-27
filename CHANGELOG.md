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
  - Ctrl+S (⌘S) saves and you go on writing, with the caret where it was. The button Save is for when you are done: it
    saves and goes back to the page. What you type while a save is on its way is kept.
  - Whoever goes elsewhere while a save is on its way is told there how it went ("Saving “Boat”…", then "“Boat” is
    saved."), and nothing claims afterwards that there is something unsaved to go on with. If it could not be saved, what
    was written is kept, with a button to go on writing.
  - Cancel in a page that was begun a moment ago and never saved moves it to the trash again, and says so, with Undo.
    Whoever only goes elsewhere is told that the page stays, with a button to move it to the trash.
  - Edit opens the text at the line that you were reading, and the page comes back at the line where you wrote, after
    Save, Cancel and Back. "Go on writing" goes on behind the last letter.
  - With Japanese input on, the wide signs begin what the narrow ones do (`ー`, `１。`, `［　］`, `＃`, `＞`), once the
    conversion is confirmed. The Enter that confirms a conversion only confirms it, in every field, in Safari too.
  - Tab stays in the text (Escape, then Tab, leads out), and the arrows go up and down the rows of a table.
- **What you have to decide** can have choices to press, and says which one the agent would take.
- **Comments on a passage open at the passage.** The words have a small marker; a press on them opens what is said in a
  card right there, with the field for an answer, and a sheet on a phone. Select words and press "Comment here" to begin.
  Notifications and the list of what happened lead to that card. All comments are still beside the page. Words that
  stand more than once in a page are marked where you selected them.
  - What tells you of an answer leads to that answer: the card of its thread has it in sight, also at the end of a
    long thread, and marks it for a moment. Without a passage it is shown among the comments beside the page. The time
    of an answer is the link to it.
  - A comment that you began about a passage is at that passage again, in its card, when the page is loaded anew or
    you come back to it.
  - A selection of more than 500 characters is marked as far as a passage goes, and the card says that it is not all
    of it. Beside the page a passage takes three lines at most.
- **Comments, wherever they are written**: beside a page, in the card of a passage and on an issue.
  - "Reply" puts the caret into the field at once, and brings it into sight under a long thread. Escape in an empty
    field closes it, and the keys are at "Reply" again.
  - What you type while a comment is on its way is the next comment: when the first one has arrived, the field holds
    only what came after it. The same holds for every field that keeps what you write, such as a wish for a project.
  - A thread that somebody settles while you read it, or while you answer in it, stays where it stood, under the line
    "Settled meanwhile", until you come to the page the next time. So does a settled thread in which you have begun
    an answer. A card whose thread was settled says so, and shows the thread among the comments.
  - Without a mouse: after you settle a thread, open it again or delete a comment, the keys are at the comment that
    took its place, not at the top of the list.
  - The names behind an "@" follow the caret: they go when it leaves the word, and they never offer your own name.
  - Correcting your comment on an issue begins with the caret behind its last letter; Escape leaves it as it was, as
    long as nothing is changed.
  - A comment of only blanks is refused with "Write something first."; "Opened again" is said after a thread was
    opened again; when the site fails, the line says so in the site's own words and not in those of a machine on the
    way.
  - The empty screen of the notifications says what is told there, and that what is said about an issue is not.
- **Issues, as a list or a board**, in the project's own screen.
  - A project opens as the board again where you chose the board last, in that browser, until you choose the list.
  - A card that you carried is pale until the site has it, and the numbers of the columns are right at once. If you go
    on to another issue or another screen meanwhile, "… is now in … · Undo" is said there, and Undo leaves you there.
    A card whose move you undo comes into sight again in a long column.
  - Without a mouse: Enter opens an issue beside the list, the next Tab leads into it, and Tab at its end leads on
    to the next row. Shift+Tab goes the same way back.
  - Labels that you tick in a menu are saved when the menu closes, in issues and in pages. Escape gives them up.
  - After the last question is answered, the list says "Nothing waits for your answer." and leads on to the open
    issues.
  - "Link an issue" offers "Related to" first, and a key that does not exist is corrected in its field.
  - "c" begins the next issue from the screen of an issue too, in the same project.
  - On a phone, the sheet of an issue is pulled down by its title too, not only by the small grip.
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
- **Filling in a page together**: two people who fill in different rows of a table, or boxes next to each other, both keep
  what they filled in, and each sees what the other one wrote. Before, the second one was told that the same lines had
  changed and to reload. Only when both fill in the same field, the line under the page asks which one stays ("Keep
  mine", "Take Mika’s"); what was typed stays in the field meanwhile, and all other fields are saved as ever.
- A page that comes back from the trash has the pages under it again that stood there when it went, as far as they are
  still where it left them. Before, they stayed one step up.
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
