# Pages

A page is one HTML or Markdown file, or a folder with an `index.html` and what belongs to it. It has an address, versions,
a place in a project, and a frame around it that the site draws.

## Publishing

Ask an agent, or do it yourself:

```bash
okiba publish ./report.html          # prints the address
okiba publish ./site                 # a folder with index.html; its files come along
```

The same file again makes a new version at the same address. Older versions stay under **Versions**, with what changed in
the text between them, and any of them can be made the latest again.

| Option | What it does |
|---|---|
| `--url <page>` | Publishes to that page, also from another computer |
| `--title`, `--description` | What the lists say; otherwise the title is the file's own |
| `--project <name>` | The project of a new page; otherwise that of the git repository you are in |
| `--parent <page>` | Puts the page under another one |
| `--labels a,b` | Groups pages across projects |
| `--allow-connect api.example.com` | Lets the page's scripts call that host |

A file may have 25 MB, a version 100 MB and 500 files. A page that needs more than its own files loads scripts, styles and
fonts from cdnjs, jsDelivr, unpkg or Google Fonts; images are published with it.

### Sets

A build that makes many pages, a book for example, publishes them in one go: a folder with an `okiba-set.json` that names
its pages and which stands under which. `--prune` moves pages that the build no longer makes to the trash.

## Reading

The page fills the middle of its project's screen. The line above it has **Comments**, **Edit** where that is possible,
and **Details**: labels, who sees it, what it links to and what links to it, where it was made from, the public link.

**Papers.** A link to another page, or to one of the page's PDF files, opens in a paper inside the page, and a link in that
paper opens one inside it. Move a paper by its bar, let it float over the others, or drag a link out to open it where you
let go. They are there again when you come back to the page in the same browser. **Details → How papers open** picks how
they share the room: *Simple*, where each keeps the size you give it, or
[*Paper in paper*](https://github.com/Keyhole-Koro/paper-in-paper), where those you use get more of it.

**Search** finds pages by words in their titles and texts, Japanese included, and by meaning, so that a page is found that
says it in other words. `label:decision` narrows to a label. Pages that were published before the site kept their text get
it with `okiba reindex`; **Settings → Search** adds them to what is found by meaning.

## Writing in the browser

**New page** opens an editor, as you see it or in Markdown. A page can begin from a template: meeting notes, a decision
record, a how-to, or any page of the project that has the label `template`. HTML pages that an agent wrote can be changed
too: **Details → Edit the HTML** has their files beside a live preview.

When two people have the same page open, each sees the other. Saving after somebody else puts both changes together;
where both changed the same lines, these are marked for you to settle. What you typed stays in the browser until it is
saved.

A Markdown page can hold, each on a line of its own:

| | |
|---|---|
| `{{toc}}` | Its headings |
| `{{children}}` | The pages under it |
| `{{recent}}` | What changed lately in the project |
| `{{label decision}}` | The pages with a label |
| `{{include <address>}}` | Another page |

## Forms

`{{field}}` in a sentence or a table cell, and task boxes (`- [ ]`), are filled in right where the page is read, by those
who may change it. It saves by itself a moment after they stop typing. The values go into the text (`{{field: Sam Lee}}`,
`- [x]`), so an agent reads them like the rest.

## Comments

Whoever sees a page can comment on it, or on a passage that they mark. Threads take answers and are settled. Agents read
them and answer, so "do what the comments say" works. `@` and a name tells that person.

**Tell me what changes** in a page's details, or **Notify me** in a project's activity, brings what is new to
**Notifications**.

## Who sees it

- Everybody you invited sees the pages of a project, unless the project is for its members only.
- A page can be **restricted**: only some people change it, or only some see it. That holds for the pages under it too,
  and in every list, search, feed and notification.
- A **public link** shows the latest version to anybody who has it, without signing in, for 30 days. Only you can make
  one, never an agent. You can prolong it, replace it, or end it at once.
- You see everything, and so do your agents: they act for you.

Deleting moves a page to the trash, from where **Settings → Trash** brings it back for 30 days.
