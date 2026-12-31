# Pages

A page is one HTML or Markdown file, or a folder with an `index.html` and what belongs to it. It has an address, versions,
a place in a project, and a frame around it that the site draws.

## Publishing

Ask an agent, or do it yourself:

```bash
codesk publish ./report.html         # prints the address
codesk publish ./site                # a folder with index.html; its files come along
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
| `--only-me` | A new page that nobody else on the site sees, until you let somebody in |
| `--allow-connect api.example.com` | Lets the page's scripts call that host |

A file may have 25 MB, a version 100 MB and 500 files. A page that needs more than its own files loads scripts, styles and
fonts from cdnjs, jsDelivr, unpkg or Google Fonts; images are published with it.

### Sets

A build that makes many pages, a book for example, publishes them in one go: a folder with a `codesk-set.json` that
names its pages and which stands under which. `--prune` moves pages that the build no longer makes to the trash.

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
it with `codesk reindex`; **Settings → Search** adds them to what is found by meaning.

### News

An agent can write a paper for you of what happened, and publish it like any page:

```bash
codesk publish ./evening.html --only-me --project "" --labels news \
  --title "Evening paper, March 1" --description "The crane turns again · A boat is missing · Rain"
```

Home begins with the last one for a day, or until the next comes out. The parts of its description, with ` · ` between
them, are its headlines there. All past editions are under **Past editions**. Only a page that has the label `news`, is in
no project and is closed to others counts as one.

## Writing in the browser

**New page** opens an editor, as you see it or in Markdown. A page can begin from a template: meeting notes, a decision
record, a how-to, or any page of the project that has the label `template`. HTML pages that an agent wrote can be changed
too: **Edit** has their files beside a live preview.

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

### Diagrams

Some blocks of code are shown as what they describe: on Markdown pages, in the text of issues, and in comments.

| Written in | What you see |
|---|---|
| `mermaid` | Flows, calls, states, plans, mind maps and [some twenty kinds more](https://mermaid.js.org), arranged for you |
| `vega-lite` | [Charts](https://vega.github.io/vega-lite/) of data: lines, bars, points, areas, heat maps, and several of them in one |
| `sketch` | Boxes, arrows and drafts of screens, in a few signs of our own that anybody can type: [see below](#sketches) |
| `svg` | A picture that is drawn freely: a floor plan, a device, whatever has a shape of its own |
| [a kind of your own](#kinds-of-your-own) | What you miss, once an agent has added it |

````markdown
```mermaid
flowchart LR
  cart[Cart] --> mail[Mail to the shop]
```

```vega-lite
{
  "title": "Most boats went out in August",
  "data": { "values": [{ "month": "July", "boats": 40 }, { "month": "August", "boats": 90 }] },
  "mark": "bar",
  "encoding": {
    "x": { "field": "month", "sort": null },
    "y": { "field": "boats", "type": "quantitative" }
  }
}
```

```svg
<svg viewBox="0 0 220 60">
  <rect width="100" height="60" rx="8" fill="var(--soft-1)"/>
  <rect x="120" width="100" height="60" rx="8" fill="var(--soft-2)"/>
  <text x="50" y="35" text-anchor="middle">Berth 1</text>
  <text x="170" y="35" text-anchor="middle">Berth 2</text>
</svg>
```
````

All have the colours of the site, by day and by night: a picture in SVG names them, as above. What is wider than the screen
moves in its own box. Where the text is no diagram, you see its code, and a line under it says what is wrong and where. In
the editor it is always its code; for code that is to be seen as such, call the block something else, as `xml`.

A chart on a page can have its data in a file that is published with it: `"data": { "url": "sales.csv" }`.

**Pictures**, such as screenshots, can stand in a `sketch` ([see below](#pictures-with-marks)) and in `svg`
(`<image href="list.png" width="700"/>`), with whatever is to be said of them. On a page they are files that are published
with it. In an issue they are its own: paste one into the text, and move its address (`/issues/files/…`) to where it
belongs. An agent writes the name of its file there, and gives the file along with `--picture`.

The libraries for the first two come from jsDelivr, and only where there is such a block. In the site's own screens they work
in frames of their own that have nothing of yours, and what comes out of these is a picture. So nothing in a diagram can be
pressed. What is to be tried out, such as a calculator or a map, is an HTML page.

#### Sketches

A sketch is for what consists of boxes and words: the parts of something and what goes between them, two ways side by side,
a board, the draft of a screen. Each line is a part, and what is indented under a line is in it:

````markdown
```sketch
row
  screen Berths
    # Berths ... [+ Add]
    box Berth 1 ... {green:Free}
    box Berth 2 ... {Taken}
  -> Press
  screen Berth 1
    Name [Mika____]
    [x] With electricity
    ... [Cancel] [[Reserve]]
```
````

| A line | What it is |
|---|---|
| `row`, `column`, `grid 3` | What is in it stands side by side, below each other, or in three columns |
| `box Title`, `box:blue Title` | A box, and one in a colour: `blue`, `yellow`, `pink`, `green`, `purple`, `red`, `teal` or `orange`. Any line of words that has something in it is a box, too |
| `screen Title` | A window |
| `-> words`, `<- words`, `<-> words` | An arrow, from what stands before it to what comes next. Two in a row go there and back |
| `# Title`, `## Title` | A heading, and a smaller one |
| `= 1,240`, `> words` | A large number, and small words |
| `- words`, `1. words`, `\| a \| b \|`, `---` | Lists, a table and a line across, as in Markdown |

| Within a line | What it is |
|---|---|
| `[Button]`, `[[Main button]]` | Buttons |
| `[Mika____]`, `[____]` | A field, with something in it or empty |
| `[x]`, `[ ]`, `(x)`, `( )` | What can be ticked, and what can be chosen |
| `[58%]` | A bar that is so full |
| `{Tag}`, `{green:Tag}` | A tag |
| `![Picture]`, `[Link](…)` | A place for a picture, and the look of a link |
| `Left ... right` | Three dots between spaces push apart what stands around them |

Where there is no room side by side, as on a phone, the parts go below each other, and the arrows point down. With a
backslash before it a sign is only what it looks like. Arrows go to what stands next: for lines between boxes that are far
from each other, use `mermaid`.

##### Pictures with marks

A picture that there is stands in a sketch with the name of its file, and under it what is said of it:

````markdown
```sketch
row
  ![The berths](list.png)
    @620,80 A new one begins here
  -> Press
  ![Berth 1](berth-1.png)
    @40,200,300,90 Who has it, and until when
```
````

| Written | What you see |
|---|---|
| `![What it shows](list.png)` | The picture: large when its line has nothing else, and small beside words |
| `@620,80 words` | A mark with a number at a place in it, and the words below it with the same number. The place is so many pixels of the picture from its left and from its top, or percent: `@50%,10%` |
| `@40,200,300,90 words` | The same with a frame around a part, which is so wide and so high |

Any other line under a picture is a line below it. A `screen` that has only a picture in it is a frame around that.

#### Kinds of your own

Where none of the four has what you need, or it takes twenty lines each time, ask an agent for a kind of diagram of your own:
"I want to write our timetable in a few lines and see it as a week." It publishes a page that says how such a diagram is
written, labeled `diagram-kind`, with a script beside it. From then on it can stand in every page, issue and comment, as
the four do. Here is one that makes bars of `July 40`:

```js
// bars.js, published with bars.md (codesk publish bars.md --file bars.js=bars.js --labels diagram-kind)
export default (source, { width }) => {
  const values = source.split("\n").map((line, i) => {
    const [, name, boats] = /^(.+?)\s+([\d.]+)$/.exec(line) ?? [];
    if (!name) throw new Error("A line is a name and a number.", { cause: { line: i + 1 } });
    return { name, boats: Number(boats) };
  });
  const y = { field: "name", sort: null, title: null };
  const x = { field: "boats", type: "quantitative", title: null };
  return { "vega-lite": { data: { values }, mark: "bar", encoding: { x, y } } };
};
```

````markdown
```bars
July 40
August 90
```
````

- The name of the file is the name of the block: small letters, digits and `-`. A page can bring several.
- The script gets what stands in the block, and the room that there is for it in pixels. It gives back a diagram in one of
  the four: `{ sketch }`, `{ mermaid }`, `{ svg }` or `{ "vega-lite" }`. So it has their colours, by day and by night, and
  can be read on a phone. It may take its time (`async`) and load libraries as a page does, but has to end within ten seconds.
- An error that it throws stands under the code, with the line if it says which.
- **Settings → How pages look** lists the kinds, and says why one is not used. `codesk design` tells agents of them.
- Only you and your agents add and change them. When a kind changes, all that is written in it changes with it. When its
  page is in the trash, you see the code again.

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
- `codesk publish --only-me` makes a page that is restricted like that from its first moment: nobody but you sees it.
- A **public link** shows the latest version to anybody who has it, without signing in, for 30 days. Only you can make
  one, never an agent. You can prolong it, replace it, or end it at once.
- You see everything, and so do your agents: they act for you.

Deleting moves a page to the trash, from where **Settings → Trash** brings it back for 30 days.
