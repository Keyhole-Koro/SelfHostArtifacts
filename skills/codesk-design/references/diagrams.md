# Diagrams

A diagram shows what prose struggles with: order, branching, who talks to whom, how parts
connect, how a thing changes state. Draw these with Mermaid: you write text, it does the layout,
and the recipe below colours it from the page's tokens in light and dark mode. Draw inline SVG
by hand only for shapes Mermaid has no type for (see "Hand-drawn SVG").

## Pick the type

| The content describes… | Mermaid | Notes |
|---|---|---|
| Steps, a procedure, a decision | `flowchart TD` | Top-down fits a phone |
| Requests between systems or people, in order | `sequenceDiagram` | Wide; scrolls on a phone |
| Something moving between states (an order, a subscription, a ticket) | `stateDiagram-v2` | |
| Parts and how they connect (architecture, data flow) | `flowchart LR` with a `subgraph` per boundary (a cloud, a region, a team) | Use `id[("Name")]` for a database |
| Tables and their relations | `erDiagram` | |

A plan with dates is a table (task, start, end, status), not a Gantt chart: Mermaid's Gantt is
hard to read on a phone.

Keep one idea per diagram and about 12 nodes at most. Split a bigger one into an overview and
details. Keep labels short (about 20 characters); put the explanation in the prose and the
caption.

## In Markdown

In a Markdown page, an issue or a comment, a block of code is all it takes:

````markdown
```mermaid
flowchart LR
  cart["Cart"] --> mail["Mail to the shop"]
```
````

CoDesk draws it, in its own colours in light and dark mode, and scrolls a wide one in its box. No script, no figure,
no highlighted node. The syntax rules below hold there too, but for the one on HTML: the source is plain text there, and
`<br>` breaks a line inside a label. `accTitle: How an order is saved` on a line of its own, after the first one, is what
a screen reader says; without it, that is the words in the diagram.

These look right there, too:

| The content describes… | Mermaid |
|---|---|
| What belongs to a subject | `mindmap` |
| Why something happens | `ishikawa-beta`: the problem, under it the kinds of causes, under these the causes, by indent |
| A plan with dates, or what happened when | `gantt`, `timeline` |
| What two or three things share | `venn-beta`: `set a["Fast"]`, `set b["Cheap"]`, `union a,b["What we take"]` |
| What to do first, by two measures | `quadrantChart` |
| How somebody fares, step by step | `journey` |
| Folders and files | `treeView-beta`, by indent |
| Classes, who does what, systems and those who use them | `classDiagram`, `usecase-beta`, `C4Context` |
| Branches, the fields of a message, a grammar | `gitGraph`, `packet`, `railroad-ebnf-beta` |
| A few things by several measures, a whole by the size of its parts | `radar-beta`, `treemap-beta` |

Put names that are not in ASCII in quotes in `gitGraph` (branches), `requirementDiagram`, `wardley-beta` and
`xychart-beta` (categories), and give `venn-beta` an id in ASCII with the name in brackets, as above. `sankey-beta` and
`eventmodeling` take only ASCII. `erDiagram` takes `客` as a name, but no `g["客"]` in the line of a relation.

For numbers, `vega-lite` is better than Mermaid's own charts: see `charts.md`.

### Sketches

`sketch` is CoDesk's own, for what consists of boxes and words rather than of lines between far things: the draft of a
screen, the parts of a system, two ways side by side, a board, a row of numbers. You say what is in what. CoDesk finds the
places, and puts below each other what has no room side by side on a phone.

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

Each line is a part. What is indented under a line, by two spaces, is in it.

| A line | What it is |
|---|---|
| `row`, `column`, `grid 3` | Side by side, below each other, or in up to nine columns as wide as each other |
| `box Title`, `box:green Title`, `box` | A box. Colours: `blue`, `yellow`, `pink`, `green`, `purple`, `red`, `teal`, `orange` |
| `Title` with lines under it | A box, too: write `box` only for an empty one, a coloured one, or one without a title |
| `screen Title`, `screen` | A window with a bar that has its title, or without one |
| `-> words`, `<- words`, `<-> words` | An arrow from what stands before it to what comes next, with words or without. Two in a row go there and back |
| `# Title`, `## Title`, `= 1,240`, `> words` | A heading, a smaller one, a large number, small words |
| `- words`, `1. words`, `---` | A list, one with numbers, a line across |
| `\| a \| b \|` | A row of a table. The first is the head when `\|---\|---:\|` follows |

Within a line: `[Button]`, `[[Main button]]`, `[Mika____]` a field, `[x]` and `[ ]` to tick, `(x)` and `( )` to choose,
`[58%]` a bar, `{Tag}` and `{red:Tag}`, `![Map]` a place for a picture that there is not yet, `[Link](…)`,
`**strong**`, `` `code` ``. Three dots between spaces push apart what stands around them: `Total ... 12`. A backslash
before a sign leaves it as it is.

```sketch
grid 3
  Boats
    = 128
    > 12 more than in July
  Berths taken
    = 58%
    [58%]
  box:red Overdue
    = 3
```

- Colour says one thing in a sketch: what is new, what is wrong, who owns it. Most boxes have none.
- `grid` for things of the same rank (options, numbers, columns of a board), `row` for a flow or for parts that differ.
- Some 15 boxes at most, and four side by side. Words as short as they would be on the screen that you draft.
- An arrow leads only to what stands next. A flow with branches, or with lines across, is a `flowchart`.
- Nothing in it can be pressed: a draft that people are to try out is an HTML page.

### Screenshots, with marks on them

What a screen looks like now, what has changed on it, where one presses: show the screen itself, and say on it what is
to be seen. A line under a picture that begins with `@` is a mark: CoDesk puts a number at that place, and the words
below the picture with the same number.

````markdown
```sketch
row
  screen Berths
    ![The list of berths, with a button at the top](list.png)
      @620,80 A new one begins here
  -> Press
  screen New berth
    ![An empty form](new.png)
      @40,200,700,180 Only the name has to be there
```
````

- `@620,80` is a place, `@40,200,700,180` a part: left, top, width, height. They count in the pixels of the file. Playwright's
  `boundingBox()` counts in those of the page: with a `deviceScaleFactor` of 2, take twice as much. `@50%,10%` works, too.
  Look at the picture before you publish: a mark that is beside its button is worse than none.
- The words in the brackets say what the picture shows, for whoever does not see it.
- A picture is large when its line has nothing else, but no higher than 560 pixels, and small beside words, as a face or a
  logo. In a `row`, a `grid` or a table several share the width: `grid 2` for before and after. More than three phones or
  two desks beside each other are too small to read.
- Any other line under a picture stands below it. For a high one, such as a phone, all of that stands beside it where there
  is room.
- A screenshot has the colours that it was taken in, by night too.
- **On a page** the pictures are files of it: publish them together. PNG, JPEG, WebP, GIF, AVIF or SVG, up to 5 MB each.
  **In an issue** or a comment, write the name of your file and give it along: `codesk issue comment HAR-12 --body-file
  said.md --picture list.png` (`pictures` in the MCP tool). What the issue shows already has an address, `/issues/files/…`, that
  can stand there as well. Pictures from elsewhere are not loaded.

### Your own drawing

For a shape that none of them has (a room, a device, how things are stacked), draw it yourself:

````markdown
```svg
<svg viewBox="0 0 330 130">
  <title>The pier: a boat at berth 1 and at berth 3, berth 2 is free</title>
  <rect y="58" width="330" height="14" rx="4" fill="var(--border-strong)"/>
  <path d="M10 10h100l22 18-22 18h-100z" fill="var(--soft-1)" stroke="var(--series-1)"/>
  <path d="M178 10h100l22 18-22 18h-100z" fill="none" stroke="currentColor" stroke-dasharray="4 4"/>
  <path d="M10 84h100l22 18-22 18h-100z" fill="var(--soft-1)" stroke="var(--series-1)"/>
  <text x="62" y="33" text-anchor="middle">Berth 1</text>
  <text x="230" y="33" text-anchor="middle">Berth 2: free</text>
  <text x="62" y="107" text-anchor="middle">Berth 3</text>
</svg>
```
````

- `viewBox` says how large it is, in pixels. The column is some 720 wide. On a phone, one of up to 480 is seen as a whole,
  and a wider one scrolls. Begin at `x="0"`, where the text around it begins.
- Its colours are the tokens of `theming.md`. For words on a coloured ground there is a pale `--soft-1` … `--soft-8`
  beside each `--series-1` … `--series-8`. Words have the colour and the font of the text by themselves, at 14px; lines
  get it as `stroke="currentColor"`. A drawing with colours of its own and none of these stands on white paper in dark
  mode.
- `<title>` is what a screen reader says.
- It is a picture: no script or link in it works, and it loads nothing from elsewhere, no fonts either. But a file of the
  page, or a picture of the issue, can stand in it, and be drawn upon:

  ````markdown
  ```svg
  <svg viewBox="0 0 1280 800" width="700">
    <title>The list is empty after the search</title>
    <image href="list.png" width="1280" height="800"/>
    <path d="M900 520 L700 380" stroke="var(--negative)" stroke-width="6"/>
    <text x="910" y="540" font-size="28" fill="var(--negative)">No word on why</text>
  </svg>
  ```
  ````

  With the size of the picture as `viewBox` you count in its pixels, and `width` says how large all of it is seen. Then
  words and lines have to be larger by as much: 28 of 1280 are 15 of 700. For marks and words below, take `sketch`.
- Code that is only to be read goes in a block `xml`.

### A kind that is missing

`design` lists the kinds of diagram that this site has besides these four. Read the page of one before you write it.

Add one when the same picture will be needed again and none of the four has it, or it takes many lines each time: a
timetable, a talk between two people, the berths of a harbour by the hour. For a single picture, draw it in `svg`. A kind
is a Markdown page labeled `diagram-kind`, with a script `<name>.js` beside it. From then on a block `<name>` is drawn in
every page, issue and comment.

```js
// talk.js: "Mika: The door is stuck." in each line. The first who speaks stands at the left.
export default (source, { width }) => {
  const lines = source.split("\n").filter((line) => line.trim());
  const first = lines[0]?.split(":")[0];
  const parts = lines.map((line, i) => {
    const [, who, words] = /^([^:]+):\s*(.+)$/.exec(line) ?? [];
    if (!words) throw new Error('A line is a name, ":" and what they say.', { cause: { line: i + 1 } });
    return who === first ? `box:blue\n  > ${who}\n  ${words}` : `box\n  > ${who}\n  ${words}`;
  });
  return { sketch: ["column", ...parts.join("\n").split("\n").map((line) => `  ${line}`)].join("\n") };
};
```

- It gets what stands in the block, and the width of its place in pixels. It returns one of `{ sketch }`, `{ mermaid }`,
  `{ svg }` or `{ "vega-lite" }`: take the first of these that will do, for CoDesk lays it out on a phone. In `svg` use the
  tokens, and draw for the `width` that you get, down to 320.
- It runs alone: no `document`, no files of the page, ten seconds at most. It can `import` a library from the hosts of
  `libraries.md` by its whole address.
- For a text that is written wrongly, throw an `Error` that says how it is right, with the line as above. Whoever wrote it
  reads that under their code.
- Few signs, one thing per line, and still readable as code: that is what one sees in the editor.

Try it before you publish, in a folder of its own:

```sh
node -e 'import("./talk.js").then(({ default: draw }) => console.log(draw("Mika: The door is stuck.\nRen: Pull.", { width: 700 })))'
```

Then write `talk.md`: what the kind is for, how it is written, and an example in a block of its own, which the page draws.
Publish it with the script, the label and one line by which other agents choose it:

```sh
codesk publish talk.md --file talk.js=talk.js --labels diagram-kind --description "What people say, as speech bubbles"
```

(`files: { "talk.js": "/abs/path/talk.js" }` in the MCP tool.) Give the script along each time that you publish the page: a
version has only the files that came with it. Then call `design`: it lists the kind, or says why it draws nothing. Tell the
user that there is a new kind, and how to write it.

A changed script draws anew all that is written in the kind already: go on reading what you have read before.

## Recipe

In an HTML page you draw them yourself. Each diagram sits in a figure with a caption, inside `.scroll-x` (see `components.md`). Write the
Mermaid source flush left inside `<div class="mermaid">`.

```html
<figure class="figure">
  <div class="scroll-x">
    <div class="mermaid" role="img" aria-label="An order request passes from the browser through Hosting and Cloud Run to Firestore">
sequenceDiagram
  participant browser as Browser
  participant hosting as Firebase Hosting
  participant api as Cloud Run (Hono)
  participant db as Firestore
  browser->>hosting: POST /api/orders
  hosting->>api: Forward with X-Forwarded-For
  api->>db: Write in a transaction
  db-->>api: OK
  api-->>browser: 201 Created
    </div>
  </div>
  <figcaption>How an order is saved. Source: server/routes/orders.ts.</figcaption>
</figure>
```

```css
.mermaid svg { display: block; margin: 0 auto; height: auto; }
.mermaid .key :is(rect, polygon, circle, path) { stroke: var(--accent) !important; stroke-width: 2px !important; }
.mermaid.is-error { white-space: pre; font: var(--text-sm)/1.6 var(--font-mono); color: var(--negative); }
.mermaid.is-error::before { content: "Diagram syntax error. Source:\A\A"; }
```

Once per page, at the end of `<body>`:

```html
<script src="https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js"></script>
<script>
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const dark = matchMedia('(prefers-color-scheme: dark)');
const diagrams = [...document.querySelectorAll('.mermaid')];
const sources = diagrams.map((el) => el.textContent);
async function drawDiagrams() {
  mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', theme: 'base', darkMode: dark.matches,
    fontFamily: css('--font-sans'), fontSize: 14,
    themeVariables: {
      background: css('--surface'), mainBkg: css('--surface-2'),
      primaryColor: css('--surface-2'), primaryTextColor: css('--text'), primaryBorderColor: css('--border-strong'),
      secondaryColor: css('--accent-soft'), tertiaryColor: css('--surface'),
      lineColor: css('--text-2'), textColor: css('--text'),
      actorBkg: css('--surface-2'), actorBorder: css('--border-strong'), actorTextColor: css('--text'),
      signalColor: css('--text-2'), signalTextColor: css('--text'),
      labelBackground: css('--surface'), edgeLabelBackground: css('--surface'),
      clusterBkg: css('--surface'), clusterBorder: css('--border-strong'),
      attributeBackgroundColorOdd: css('--surface'), attributeBackgroundColorEven: css('--surface-2'),
    },
  });
  const valid = [];
  for (const [i, el] of diagrams.entries()) {
    el.removeAttribute('data-processed');
    el.textContent = sources[i].trim();
    const ok = await mermaid.parse(sources[i], { suppressErrors: true });
    el.classList.toggle('is-error', !ok); // a broken diagram shows its source instead
    if (ok) valid.push(el);
  }
  await mermaid.run({ nodes: valid });
  // Shrink to the column, but never below 80% of natural size: past that, scroll instead.
  for (const svg of document.querySelectorAll('.mermaid svg')) {
    svg.style.minWidth = `${Math.round(svg.viewBox.baseVal.width * 0.8)}px`;
  }
}
drawDiagrams();
dark.addEventListener('change', drawDiagrams);
</script>
```

This works in the page's sandbox (Mermaid does not need storage), redraws when the colour scheme
changes, and keeps text readable on a phone by scrolling wide diagrams inside their box.

## Syntax rules

You cannot see the page, and one mistake turns a diagram into a red "Diagram syntax error" box.
Each rule below is a mistake that breaks parsing:

- **IDs are ASCII; text goes in a label.** `api["Cloud Run (Hono)"]`, `state "有料" as paid`,
  `participant api as Cloud Run (Hono)`. A non-ASCII ID breaks `class` in a state diagram;
  keeping every ID ASCII makes the rule simple.
- **Quote every flowchart label**: `api["Cloud Run (Hono)"]`, not `api(Cloud Run (Hono))`.
  Brackets, parentheses and colons inside an unquoted label end it early.
- **`end` is reserved** in flowcharts: never use it as an ID (`done` works).
- **No `;` in a sequence message**: it ends the statement. **No second `:` in a state
  transition label** (`a --> b: 10:00 run` breaks; write `a --> b: run at 10 am`).
- **The source is HTML text.** `<br>` becomes an HTML tag and vanishes before Mermaid sees it,
  and a bare `<` or `&` can do the same; write `&lt;` and `&amp;`. For a line break inside a
  label, use a Markdown string with a real newline:
  ``done["`Booking complete
  Email sent`"]``
- **No colours in the source.** No `style`, no colours in `classDef`, no `%%{init}%%` themes:
  the script takes colours from the tokens, so they follow dark mode. (`classDef` cannot even
  parse `var(--accent)`.)

## Highlight one node

To point at the node the text is about, give it the `key` class; the CSS above draws it in the
accent colour. One per diagram, like the accent everywhere else.

```
  classDef key stroke-width:2px
  class api key
```

State diagrams need the `classDef` line; flowcharts work with or without it, so always write it.

## Hand-drawn SVG

For shapes Mermaid has no type for (a screen layout sketch, a timeline drawn to scale, a 2×2
matrix, stacked layers), draw inline SVG: boxes, arrows and short labels, coloured with the
tokens (`fill="var(--surface)"`, `stroke="var(--border-strong)"`, arrows in `var(--accent)`). Set
a `viewBox`, `width="100%"`, a `min-width` that keeps the labels readable, and put it in
`.scroll-x` so it scrolls on a phone instead of shrinking to unreadable text. Give it
`role="img"` and an `aria-label` that says what it shows. Size boxes to their longest label plus
`--space-3` padding.
