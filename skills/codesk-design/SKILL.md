--- name: codesk-design description: How to design and write an HTML page that will be published with the self-hosted
`codesk` tool (a report, dashboard, explainer, chart, comparison, notes or any page the user will open in a browser).
Read before writing the page's HTML, CSS or scripts. ---

# Designing a page for `codesk`

The page is published privately and opened in a browser on a desktop or a phone, in light or dark
mode. It runs in a sandbox with no origin (see "Sandbox"). Aim for a page that looks deliberate:
calm, legible, consistent, with one clear message at the top.

## Workflow

1. **Read the user's own instructions**: call the `design` tool (or run `codesk design`). It
   returns what the user wrote about how their pages should look and read, for every page and for
   this project. Follow them where they differ from this skill: language, tone, shape, colours,
   fonts, density. Only "Sandbox", the allowed hosts and "No secrets" below always hold, because
   a page that breaks them does not work or gives something away.
2. **Decide the message.** Write down, for yourself, the one sentence the reader should take away.
   It becomes the `<h1>` or the lead paragraph. A page is not a chat reply: no "Here is your
   page", no recap of the request, no closing summary of what you did.
3. **Pick one shape** (see "Shapes"). Do not mix them.
4. **List the figures.** Go through the content with "When to draw" and note every figure the
   page needs, before writing any prose.
5. **Start from `references/starter.html`.** Copy it, keep its tokens and base styles, and add
   only what this page needs from `references/components.md`.
6. **Fill it with the real content.** Real numbers, real names, real units. No lorem ipsum, no
   placeholder charts, no "TODO".
7. **Check it** with the list at the end, then publish (see the codesk-publish skill).

## Shapes

| Shape | Use for | Structure |
|---|---|---|
| **Document** | Explanations, reports, notes, decisions | `<h1>`, a lead paragraph, `<h2>` sections of prose, a figure for every flow, structure or change of state (see "When to draw"), tables for exact values |
| **Dashboard** | Numbers to monitor or compare | A row of 2–4 stat tiles, then 1–3 charts, then the detailed table |
| **Tool** | Something to interact with (a calculator, a filterable list) | Controls on top or on the left, the result next to them, an explanation below |

## When to draw

Readers grasp a sequence, a structure or a change of state faster from a picture than from
paragraphs or bullets. When the content has one of these, the figure is part of the page, not an
extra:

| The content has… | Draw | How |
|---|---|---|
| A procedure or decision with 3 or more steps | Flowchart | `references/diagrams.md` |
| Requests passing between 3 or more systems or people | Sequence diagram | `references/diagrams.md` |
| Something that changes state (an order, a contract, a ticket) | State diagram | `references/diagrams.md` |
| Parts and how they connect (architecture, data flow, who owns what) | Block diagram | `references/diagrams.md` |
| A screen that is to be built | Draft of the screen | `references/diagrams.md`, "Sketches" |
| A screen as it is, what is wrong on it, before and after | Screenshot with marks | `references/diagrams.md`, "Screenshots, with marks on them" |
| What none of these has, and will be needed again | A kind of its own | `references/diagrams.md`, "A kind that is missing" |
| Numbers over time or across categories | Chart | `references/charts.md` |

In a Markdown page, an issue or a comment each of these is a block of code: see "In Markdown" in both
files.

Each figure sits next to the prose it explains and has a caption that says what it shows. The
prose still makes the point; the figure lets the reader check it at a glance.

Do not draw a list of independent items (a list or a table), exact values (a table) or a single
fact (a sentence or a stat tile).

## Non-negotiables

- `<!doctype html>`, `<html lang="…">` in the content's language, `<meta charset="utf-8">`,
  `<meta name="viewport" content="width=device-width, initial-scale=1">`.
- `<title>`: a name of two to four words (`Q3 Sales`, `Setup Explained`). Never a sentence.
- Every colour comes from a token on `:root`, and the tokens are redefined for dark mode.
  `body` sets `background` and `color` from tokens. See `references/theming.md`.
- Text sizes and spacing come from the scales in `references/typography.md` and
  `references/layout.md`. No one-off values like `font-size: 15.5px` or `margin: 13px`.
- Works at 360px wide: 16px side padding, no sideways page scroll. Wide tables, code and
  diagrams scroll inside their own box.
- External scripts, styles and fonts only from the hosts in `references/libraries.md`, with an
  exact version. Everything else is blocked.
- No secrets, tokens, passwords, internal hostnames or personal data in the page or its files.
- Numbers say where they come from (caption, footnote or a Sources section) unless obvious.

## Taste

- **One accent colour.** Use it for links, the primary action and the single most important
  mark. Everything else is neutral. Status colours (positive, negative, warning) only for status.
- **Hierarchy by size and weight, not by colour or boxes.** A clear `<h1>`, quieter `<h2>`, body
  text, and muted secondary text cover almost everything.
- **Whitespace is structure.** Separate sections with space (and at most a hairline border),
  not with heavy boxes, shadows or background stripes. Cards only for things that are
  genuinely separate items (stat tiles, list items).
- **Few borders, soft corners, almost no shadows.** 1px borders in `--border`, radius 6–10px.
- **Numbers are aligned.** `font-variant-numeric: tabular-nums`, right-aligned in tables, with
  units and thousands separators (`Intl.NumberFormat`).
- **Charts state the finding.** The chart title is the takeaway ("Sign-ups doubled after the
  redesign"), not the metric name. See `references/charts.md`.
- **No decoration for its own sake**: no gradients on text, no emoji as icons, no animation that
  does not explain something, no hero images. A diagram that shows how something works is
  content, not decoration.

## Sandbox

The page runs in a sandboxed frame with an opaque origin:

- `localStorage`, `sessionStorage`, `indexedDB` and `document.cookie` throw. Keep state in memory
  (wrap any access in `try/catch` if a library touches them). The page is not reloaded while it
  is open, so that state lasts.
- The page's `#fragment` shows in the viewer's address bar. To let a link or a reload open the
  same place (a tab, a filter, an open section), write it to the fragment with
  `history.replaceState(null, "", "#…")` and read `location.hash` at start. A fragment the reader
  types into the address bar reaches the page as `hashchange`.
- `fetch` works for the page's own files (`fetch("data.json")`) and, only when the page was
  published with `allow_connect`, for those hosts. This keeps a page from sending out what it
  holds, but not every way is closed (WebRTC, a tab that opens after a click). So do not run code
  that came from somebody else's text in a page.
- Images, fonts and media load from the page's own files, `data:` URLs and the allowed CDNs.
  Download any image you need and publish it with the page.
- `alert`, forms, downloads and links that open a new tab work. Service workers do not.
- A link to one of the page's own PDF files (`<a href="files/report.pdf">`) opens it in the
  viewer, in a paper inside the page, where the reader can scroll, find and zoom. A `download`
  attribute keeps the link a download. There is no need to turn a PDF into images to show it.
- A link to another page on the site (`/a/<id>`) opens that page in a paper inside this one, so
  related pages can be read side by side. Link to them instead of copying their content.

## Check before publishing

- [ ] The page follows the user's own instructions (`design`), where there are any.
- [ ] The first screen says what the page is about and the main finding.
- [ ] Every flow, structure and change of state in the content has its figure ("When to draw"),
      with a caption.
- [ ] Every Mermaid diagram follows the syntax rules in `references/diagrams.md`.
- [ ] At 360px: nothing overflows the page; tables and diagrams scroll inside their box.
- [ ] Dark mode: no fixed colour anywhere (search the file for `#` and `rgb` outside `:root`).
- [ ] Every text size and gap comes from the scales.
- [ ] Every chart has a takeaway title, labelled axes with units, and a source.
- [ ] Every `<script src>` and stylesheet is on an allowed host with a pinned version.
- [ ] No chat-style filler ("Here is…", "I hope this helps").
