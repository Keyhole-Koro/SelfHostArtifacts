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
  of a page, an issue beside a list) is one step, however often you look and whatever you look at; so is a comparison of
  two versions, whichever ones you choose. Closing it, the button
  Save and Cancel lead back to the step before, so that Back never opens again what you have closed, and never shows the
  same screen twice. (Ctrl+S in the editor of a page saves and stays there.)
- **A press is answered at once, where you pressed.** What you press looks pressed until its screen is there, also on a
  slow line. Pressing it again does not ask for the screen anew. A page whose text is late says "Loading…" in its place.
  The state of an issue shows what you chose at once, and a second choice made meanwhile is sent after the first.
- **A press does what you pressed.** The second press of a double click or a double tap is not taken by what the first
  one has brought to that spot. A press beside an open menu only closes the menu. What the pointer rests on stays in its
  place when the screen follows what agents do. The line with "Undo" stays while the pointer is on it. And when you are
  signed out, a change of state no longer says that what you wrote is kept.
- **The keys are where you look.** A page chosen in the left list takes the keys: Space and Page Down scroll it at
  once. So does a paper that a link has opened: Space scrolls it, and Escape closes it. Escape closes what is open (a
  menu, the panel, the paper used last) also after a click into the text of a page or of a paper, in Safari also when
  that click follows quickly on one in a paper. Coming back to search results that you had scrolled, the keys are not
  in the field above, out of sight. After "Got it", "Float" and "Put back" the keys are not lost.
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
- **A slow or failing line says so, and nothing is made twice.** A press that waits for five seconds says "Still trying…"
  with a button that gives it up, and after twenty seconds without a word from the site it ends by itself. A comment, an
  issue or a page whose answer was lost on the way is made once, however often it is sent again: the site knows each send
  by a key (a new table, `sends`, with a row for each such send, kept for a day). What was not sent stays in its form,
  with a line under it that says so and a button "Try again", until it is sent. The settings, which keep nothing on the
  device, no longer lead away to sign in: the line says to sign in in another tab, and the words stay where they are.
- A page whose own script kept the screen busy until its window was closed, two times in a row, is not run the next time
  that it is opened on that device: its place says so, with a button "Run it anyway", and the screen around it works, so that the page can
  be moved to the trash or taken back to an older version. Before, such a page could only be removed by an agent.
- **New editors** for Markdown and HTML. Drafts stay in the browser, a change of one word changes one word in the file, and
  the HTML editor shows which file a mistake is in.
  - Ctrl+S (⌘S) saves and you go on writing, with the caret where it was. The button Save is for when you are done: it
    saves and goes back to the page. What you type while a save is on its way is kept, also when somebody else has
    changed the same lines meanwhile: the two sides to choose from are those of the text as it stands by then.
  - Pressing Ctrl+S or Save once more while a save is on its way is not lost on a slow line: what you wrote since is
    saved right after it, and Save leads back to the page then. Without a second press the line says "Saved at 17:13.
    What you wrote since is not saved yet."
  - Whoever goes elsewhere while a save is on its way is told there how it went ("Saving “Boat”…", then "“Boat” is
    saved."), and nothing claims afterwards that there is something unsaved to go on with. If it could not be saved, what
    was written is kept, with a button to go on writing.
  - Whoever has the same page open in two tabs, or on two devices, is not set against their own name when both have
    changed the same lines ("You changed the same place in version 2, in another tab or on another device", and the
    choices are "This tab", "Version 2" and "Both"), and hears of the other save as soon as they look at the tab again.
  - Cancel in a page that was begun a moment ago and never saved moves it to the trash again, and says so, with Undo.
    Whoever only goes elsewhere is told that the page stays, with a button to move it to the trash. From then on, and
    for whoever comes back to it later, Cancel is the plain Cancel: the page stays.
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
    Where you change a text that is there already (the description or the title of an issue, your own comment), all
    of it stays for the next save.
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
    What you tick after opening the menu again, while the first ones are still on their way, is saved after them.
  - After the last question is answered, the list says "Nothing waits for your answer." and leads on to the open
    issues.
  - "Link an issue" offers "Related to" first, and a key that does not exist is corrected in its field.
  - "c" begins the next issue from the screen of an issue too, in the same project.
  - On a phone, the sheet of an issue is pulled down by its title too, not only by the small grip.
- **An issue can say where it is worked on.** A program that shows your conversations with agents, such as Agent Deck,
  tells the site which of them work on which issue and how each stands (`rolltop issue work`, `rolltop issue deck`;
  [docs/issues.md](docs/issues.md)). It changes nothing of the issue, and agents do not use it: they take an issue up
  with `rolltop issue start`, as before.
  - The lists and the board mark an issue that is worked on: "laptop asks" and "laptop awaits your reply" where a
    conversation needs you, a dot and the computer's name where it works. The issue names its conversations under
    "Conversations at work", each with its computer, agent and branch, how it stands and since when, and leads into the
    Deck of those whose Deck has said where it is. A screen that stays open follows them without reading its list anew.
  - "Start in Agent Deck" on an issue begins a conversation on it, in the Deck of a computer that has said where its
    Deck is. Settings → Computers shows that address, and takes it off.
  - People you invited see on which computer an issue is worked on, by which agent and on which branch. They are not
    told what a conversation is called or what it waits for, and get no way into it.
  - `rolltop issue list --json` and `rolltop issue show --json` have the conversations of each issue under `work`, an
    empty list where there are none.
  - `rolltop issue pulse --json` has a second value, `w`, which changes with those conversations. `v` is as it was.
  - A command on issues that was asked for `--json` and fails prints `{ "error": { "code", "message" } }` in one line
    on standard output. The exit code and what is said on standard error are as they were.
- **The site can move to another address, and the old one goes on leading to it.** Run `pnpm run deploy`
  with the new hostname: it asks about the old one, and moves the site only when the new address answers. Without a move
  nothing is different. The steps, and how to go back, are in
  [docs/deploy.md](docs/deploy.md#moving-to-another-address).
  - Links to the old address open the same page, issue, comment or public link at the new one. In pages, issues and
    comments they are links to a page of the site as before: with its title, as a paper, and counted under "linked from".
    The texts themselves stay as they were written.
  - Passkeys that were made at the old address sign in at the new one. Signing in has a button for each address while
    somebody has such a passkey. A browser that cannot use it from there asks for it at the old address and comes back
    signed in. Once you are asked whether to create a passkey for the new address, and Account says where each one was made.
  - Computers that are paired go along by themselves: the command says once that the site has moved, and goes on there with
    the same key, so the vault stays open to it. It takes addresses of pages with the old host and the new one.
    `rolltop setup --host <new host>` does not pair such a computer again.
  - GitHub's webhooks and links to secrets go on working at the old address.
  - A tab that was open when the site moved says so and saves nothing. What you wrote stays in it, to be copied.
  - Everybody signs in once more, as a browser keeps that for each address. The same holds for drafts: send yours
    before you move.
- Answers and undoing take the place of "Are you sure?".

### Better

- The command starts faster and brings 3 packages instead of 98.
- Mistakes are refused with what to do next. MCP tools no longer pass over an argument that they do not know.
- Publishing a folder names the files that it leaves out.
- Lists, search and feeds read far fewer rows of the database.
- A reader of a public page who follows a link to another page of the site is told that this is not public, and whom to
  ask, in place of a bare screen for signing in. Whether there is a page behind the link, they do not learn.
  You are told so before: the line "Public link" in a page's details says how many pages it links to that stay
  closed to whoever has only the link.
- In a PDF, Ctrl (Cmd on a Mac) with the wheel, with plus, minus and 0, and two fingers on a trackpad make the PDF
  larger and smaller, not the whole site. The wheel zooms around the place that the pointer is on.
- A picture that is too large for an issue (over 15 MB) is refused at once and by its name, before any of it is sent.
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
- A link in a page to another screen of the site, such as an issue or a project, opens that in a tab. Before, the page
  went blank in its frame. A reader of a public page is told there that this is not public, as for a link to a page; a
  link to another public page leads to it.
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
- The screen with the QR code says by itself that the code is over, once a phone has read it or its two minutes are up.
  Before, it went on showing a code that did nothing until the screen was loaded anew.
- Settings, People: each invite link that nobody has used has a line of its own, which says until when it works, and
  its own Cancel. Before, one button cancelled all of them at once.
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
- **Filling in a page together**: two people who fill in different rows of a table, or boxes next to each other, both keep
  what they filled in, and each sees what the other one wrote. Before, the second one was told that the same lines had
  changed and to reload. Only when both fill in the same field, the line under the page asks which one stays ("Keep
  mine", "Take Mika’s"); what was typed stays in the field meanwhile, and all other fields are saved as ever. Whoever
  writes on in a field while their own save of it is on its way, on a slow line, is asked nothing: the rest is saved
  next, also for somebody who has left the page meanwhile.
- Whoever fills in a page after their session has run out loses nothing: what they filled in is kept on the device, as
  a comment is, and is saved once they have signed in, in the same tab or in another one. Before, they were told to
  copy it by hand, and found the fields empty after signing in.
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
