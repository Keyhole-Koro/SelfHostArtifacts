/** The styles of the issues' pages, beside those that all our pages share. */
export const ISSUE_STYLES = `
:root { --st-progress: #b7791f; --st-review: #1d7a46; --st-done: #5b5bd6; --pr-merged: #7a4bd0; }
@media (prefers-color-scheme: dark) { :root { --st-progress: #e5b13a; --st-review: #4cc27e; --st-done: #8f8ff5; --pr-merged: #b08cf5; } }
.st { flex: none; display: block; }
.st-backlog, .st-canceled { color: var(--text-3); } .st-todo { color: var(--text-2); } .st-in_progress { color: var(--st-progress); } .st-in_review { color: var(--st-review); } .st-done { color: var(--st-done); }
.st-cut { stroke: var(--bg); }
.pri { flex: none; color: var(--text-2); display: block; } .pri-1 { color: var(--warning); }
.crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1) var(--space-2); color: var(--text-2); font-size: var(--text-sm); margin: 0 0 var(--space-2); }
.crumbs a { color: var(--text-2); } .crumbs a:hover { color: var(--text); }

/* ---- The bar above a list ---- */
.chips { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: 0 0 var(--space-4); }
.chips a { padding: 5px var(--space-3); font-size: var(--text-sm); color: var(--text-2); border: 1px solid var(--border); border-radius: 999px; background: var(--surface); } .chips a:hover { text-decoration: none; color: var(--text); border-color: var(--border-strong); }
.chips a[aria-current] { background: var(--accent-soft); border-color: var(--accent); color: var(--text); font-weight: 600; } .chips .n { color: var(--text-2); font-weight: 400; font-variant-numeric: tabular-nums; }
.seg { display: inline-flex; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); overflow: hidden; background: var(--surface); }
.seg a { padding: 6px var(--space-3); font-size: var(--text-sm); color: var(--text-2); } .seg a:hover { text-decoration: none; color: var(--text); }
.seg a[aria-current] { background: var(--surface-2); color: var(--text); font-weight: 600; }
.filters { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: 0 0 var(--space-5); align-items: center; }
.filters input[type=search] { flex: 1 1 180px; width: auto; min-width: 0; font-size: var(--text-sm); }
.filters select, .side-form select, .new-issue select { font: inherit; font-size: var(--text-sm); padding: 7px var(--space-2); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); max-width: 100%; }
.filters select { flex: 0 1 auto; max-width: 200px; }
.filters > span:empty { display: none; }
@media (max-width: 640px) { .filters input[type=search] { flex-basis: 100%; } .filters select { flex: 1 1 0; } }
.head-side { display: flex; gap: var(--space-2); align-items: center; flex-wrap: wrap; }

/* ---- Lists ---- */
.group { margin: 0 0 var(--space-5); }
.group > summary, .group > .group-head { list-style: none; display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-2); font-size: var(--text-sm); font-weight: 650; background: var(--surface-2); border-radius: var(--radius-sm); }
.group > summary { cursor: pointer; } .group > summary::-webkit-details-marker { display: none; }
.group > summary::after { content: "▸"; color: var(--text-3); font-size: 11px; order: 1; } .group[open] > summary::after { transform: rotate(90deg); }
.group .n { color: var(--text-2); font-weight: 500; font-variant-numeric: tabular-nums; }
.group .add { order: 2; margin-left: auto; color: var(--text-2); font-size: 18px; line-height: 1; padding: 4px 10px; margin-block: -4px; border-radius: var(--radius-sm); } .group .add:hover { background: var(--surface); color: var(--text); text-decoration: none; }
.issues { list-style: none; margin: 0; padding: 0; }
.irow { position: relative; display: grid; grid-template-columns: 32px 74px minmax(0, 1fr) fit-content(56%); align-items: center; gap: 0 var(--space-2); padding: 7px var(--space-2) 7px 0; border-bottom: 1px solid var(--border); min-height: 44px; }
.irow:hover { background: var(--surface-2); }
.irow .st-btn, .card-issue .st-btn { position: relative; z-index: 1; display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; background: none; border-radius: var(--radius-sm); font: inherit; }
button.st-btn { cursor: pointer; } button.st-btn:hover { background: color-mix(in srgb, var(--text) 8%, transparent); }
.ikey { color: var(--text-2); font-size: var(--text-sm); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ititle { color: var(--text); font-weight: 500; overflow-wrap: anywhere; } .ititle:hover { text-decoration: none; }
.irow .ititle::after, .card-issue .ititle::after { content: ""; position: absolute; inset: 0; }
.imeta { display: flex; align-items: center; gap: var(--space-2); color: var(--text-2); font-size: var(--text-xs); font-variant-numeric: tabular-nums; white-space: nowrap; min-width: 0; justify-content: flex-end; }
.imeta time { min-width: 62px; text-align: right; }
.lab { display: inline-block; font-size: var(--text-xs); line-height: 1.6; padding: 0 var(--space-2); border-radius: 999px; border: 1px solid var(--border); color: var(--text-2); white-space: nowrap; background: var(--surface); }
.lab.mile { border-style: dashed; }
.blocked { color: var(--negative); font-weight: 600; } .waits { color: var(--warning); font-weight: 600; }
.prog { display: inline-flex; align-items: center; gap: 4px; } .prog i { width: 12px; height: 12px; border-radius: 50%; background: conic-gradient(var(--st-review) var(--p), var(--border-strong) 0); mask: radial-gradient(circle, transparent 3px, #000 3.5px); -webkit-mask: radial-gradient(circle, transparent 3px, #000 3.5px); }
.pr { position: relative; z-index: 1; display: inline-flex; align-items: center; gap: 3px; color: var(--text-2); } .pr-open { color: var(--st-review); } .pr-merged { color: var(--pr-merged); } .pr-closed { color: var(--negative); }
.said-n { display: inline-flex; align-items: center; gap: 3px; }
@media (max-width: 820px) {
  .irow { grid-template-columns: 32px auto minmax(0, 1fr); padding-block: var(--space-2); }
  .irow .st-btn { grid-row: 1; align-self: start; margin-top: -4px; }
  .irow .ititle { grid-column: 2 / -1; grid-row: 1; }
  .irow .ikey { grid-column: 2; grid-row: 2; font-size: var(--text-xs); }
  .irow .imeta { grid-column: 3; grid-row: 2; justify-content: flex-start; flex-wrap: wrap; gap: 2px var(--space-2); white-space: normal; }
  .imeta time { min-width: 0; }
}
.more { display: inline-block; padding: var(--space-2) 0 0 40px; font-size: var(--text-sm); }
.pages { display: flex; justify-content: space-between; gap: var(--space-4); padding: var(--space-3) var(--space-2); font-size: var(--text-sm); } .pages [rel=next] { margin-left: auto; }

/* ---- What waits for a decision ---- */
.decide { margin: 0 0 var(--space-6); border: 1px solid color-mix(in srgb, var(--warning) 45%, var(--border)); border-radius: var(--radius); background: color-mix(in srgb, var(--warning) 5%, var(--surface)); overflow: hidden; }
.decide > h2, .decide > summary { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-3) var(--space-4); color: var(--warning); font-size: var(--text-sm); font-weight: 650; }
.decide > summary { cursor: pointer; list-style: none; } .decide > summary::-webkit-details-marker { display: none; } .decide > summary::after { content: "▸"; font-size: 11px; } .decide[open] > summary::after { transform: rotate(90deg); }
.decide .n { font-weight: 500; }
.decide-one { border-top: 1px solid color-mix(in srgb, var(--warning) 22%, var(--border)); }
.decide-one > summary { list-style: none; cursor: pointer; display: grid; grid-template-columns: 15px auto minmax(0, 1fr) auto; align-items: baseline; gap: 0 var(--space-2); padding: 10px var(--space-4); } .decide-one > summary > svg { align-self: start; margin-top: 5px; } .decide-one > summary::-webkit-details-marker { display: none; } .decide-one > summary:hover { background: color-mix(in srgb, var(--warning) 6%, transparent); }
.decide-one > summary .gist { grid-column: 2 / -1; color: var(--text-2); font-size: var(--text-sm); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .decide-one[open] > summary .gist { display: none; } .decide-one > summary time { color: var(--text-2); font-size: var(--text-xs); }
.decide-one > .full { padding: var(--space-1) var(--space-4) var(--space-4); } .decide-one > .full + .full, .decide-one.alone > .full { padding-top: var(--space-3); }
.decide-one > .full + .full { border-top: 1px solid color-mix(in srgb, var(--warning) 22%, var(--border)); }
.decide-one .who { color: var(--text-2); font-size: var(--text-xs); margin: 0 0 var(--space-2); }
.decide > .rest { display: block; padding: 10px var(--space-4); border-top: 1px solid color-mix(in srgb, var(--warning) 22%, var(--border)); color: var(--text-2); font-size: var(--text-sm); }
.answer { display: grid; gap: var(--space-2); margin: var(--space-3) 0 0; }
@media (max-width: 640px) {
  .decide-one > summary { grid-template-columns: 15px auto minmax(0, 1fr) auto; row-gap: 2px; }
  .decide-one > summary b { grid-area: 1 / 2 / 2 / -1; } .decide-one > summary .ikey { grid-area: 2 / 2; font-size: var(--text-xs); } .decide-one > summary .gist { grid-area: 2 / 3; font-size: var(--text-xs); } .decide-one > summary time { grid-area: 2 / 4; } .decide-one > summary .st { align-self: start; margin-top: 5px; }
}
.choices { display: grid; gap: var(--space-2); }
.choices label { display: flex; align-items: center; gap: var(--space-3); margin: 0; padding: 10px var(--space-3); font-weight: 400; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); font-size: var(--text-sm); cursor: pointer; }
.choices label:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); font-weight: 600; }
.choices input { accent-color: var(--accent); margin: 0; width: 17px; height: 17px; flex: none; }
.answer .row { display: flex; gap: var(--space-2); align-items: center; flex-wrap: wrap; }

/* ---- Board ---- */
.board { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(250px, 1fr); gap: var(--space-3); overflow-x: auto; scroll-snap-type: x proximity; padding-bottom: var(--space-4); align-items: start; }
.col { scroll-snap-align: start; background: var(--surface-2); border-radius: var(--radius); padding: var(--space-2); min-height: 120px; }
.col > h2 { display: flex; align-items: center; gap: var(--space-2); font-size: var(--text-sm); padding: var(--space-1) var(--space-1) var(--space-2); } .col .n { color: var(--text-2); font-weight: 500; } .col .add { margin-left: auto; color: var(--text-2); font-size: 18px; line-height: 1; padding: 2px 8px; border-radius: var(--radius-sm); } .col .add:hover { text-decoration: none; background: var(--surface); }
.col.over { outline: 2px solid var(--accent); outline-offset: -2px; }
.cards { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
.card-issue { position: relative; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: var(--space-2) var(--space-3) var(--space-3); display: grid; gap: var(--space-1); }
.card-issue:hover { border-color: var(--border-strong); } .card-issue.lifted { opacity: .45; }
.card-issue .top-line { display: flex; align-items: center; justify-content: space-between; margin-right: -8px; } .card-issue .ititle { font-size: var(--text-sm); line-height: 1.45; }
.card-issue .imeta { justify-content: flex-start; flex-wrap: wrap; white-space: normal; gap: 2px var(--space-2); } .card-issue .imeta time { min-width: 0; }
.col .more { padding: var(--space-3) var(--space-1) var(--space-1); }
.menu-state { position: absolute; z-index: 30; min-width: 190px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: 0 6px 24px rgb(0 0 0 / .18); padding: var(--space-1); }
.menu-state button { width: 100%; justify-content: flex-start; border: 0; background: none; font-weight: 500; padding: 10px var(--space-3); } .menu-state button[aria-checked=true] { background: var(--surface-2); font-weight: 650; }

/* ---- One issue ---- */
[data-part=ask] { scroll-margin-top: 72px; }
.issue { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 0 var(--space-7); align-items: start; }
.issue h1 { overflow-wrap: anywhere; }
.issue-main { min-width: 0; grid-column: 1; }
.issue-side { grid-column: 2; position: sticky; top: 72px; font-size: var(--text-sm); max-height: calc(100vh - 88px); overflow-y: auto; padding: 0 2px var(--space-4); }
.side-form { margin: 0 0 var(--space-3); } .side-form > label, .side-block > h3 { font-size: var(--text-xs); font-weight: 600; color: var(--text-2); margin: 0 0 var(--space-1); letter-spacing: .01em; }
.side-form select { width: 100%; } .side-block { margin: 0 0 var(--space-3); }
.with-icon { display: flex; align-items: center; gap: var(--space-2); }
.linked { list-style: none; margin: 0; padding: 0; } .linked li { display: flex; align-items: center; gap: var(--space-2); padding: 3px 0; min-width: 0; } .linked a:not(.pr) { color: var(--text); min-width: 0; overflow-wrap: anywhere; flex: 1; } .linked .pr { flex: none; font-size: var(--text-sm); } .linked .ikey { flex: none; }
.linked li.closed a:not(.pr) { color: var(--text-2); } .linked form { margin: 0; flex: none; } .x { border: 0; background: none; color: var(--text-3); padding: 2px 8px; font-size: 16px; line-height: 1.2; } .x:hover { color: var(--negative); }
.pick > summary { cursor: pointer; list-style: none; color: var(--accent); font-size: var(--text-sm); padding: var(--space-1) 0; } .pick > summary::-webkit-details-marker { display: none; }
.pick form { display: grid; gap: var(--space-2); padding: var(--space-2) 0; } .pick .checks { max-height: 220px; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius-sm); padding: var(--space-1); } .pick .checks label { font-weight: 400; display: flex; gap: var(--space-2); align-items: center; margin: 0; padding: 6px var(--space-2); color: var(--text); border-radius: 4px; } .pick .checks label:hover { background: var(--surface-2); }
.meta-times { color: var(--text-2); font-size: var(--text-xs); line-height: 1.8; }
.block { margin: 0 0 var(--space-6); } .block > h2 { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); font-size: var(--text-sm); color: var(--text-2); margin-bottom: var(--space-2); }
.edit > summary { list-style: none; cursor: pointer; display: inline-block; color: var(--accent); font-size: var(--text-sm); font-weight: 500; padding: var(--space-1) 0; } .edit > summary::-webkit-details-marker { display: none; }
.edit form, .new-issue, .comment-box { display: grid; gap: var(--space-2); }
.issue textarea, .new-issue textarea, .decide textarea { width: 100%; font: inherit; font-size: var(--text-md); line-height: 1.55; padding: var(--space-2) var(--space-3); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); resize: vertical; field-sizing: content; min-height: 84px; max-height: 70vh; }
.decide textarea { min-height: 44px; } .new-issue textarea { min-height: 220px; } .issue textarea.drop, .new-issue textarea.drop { outline: 2px dashed var(--accent); }
.buttons { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; } .buttons .grow { flex: 1; }
.pictures { cursor: pointer; margin: 0; color: var(--text-2); font-size: var(--text-sm); padding: 6px var(--space-2); border-radius: var(--radius-sm); } .pictures:hover { background: var(--surface-2); color: var(--text); } .pictures input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.preview { border: 1px dashed var(--border-strong); border-radius: var(--radius-sm); padding: var(--space-3); min-height: 84px; }
.talk { list-style: none; margin: 0 0 var(--space-4); padding: 0; }
.talk > li { position: relative; padding: 0 0 var(--space-3); }
.did { display: flex; gap: var(--space-2); align-items: baseline; color: var(--text-2); font-size: var(--text-sm); overflow-wrap: anywhere; } .did::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--border-strong); transform: translateY(-2px); margin: 0 4px 0 10px; } .did b { font-weight: 600; color: var(--text); } .did a { color: var(--text); text-decoration: underline; text-decoration-color: var(--border-strong); text-underline-offset: 2px; }
.runs > summary { cursor: pointer; color: var(--text-2); font-size: var(--text-sm); padding: 0 0 var(--space-3) 26px; } .runs .did { padding-bottom: var(--space-3); }
.said { border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); padding: var(--space-3) var(--space-4); scroll-margin-top: 72px; } .said:target { border-color: var(--accent); }
.said.asks { border-color: color-mix(in srgb, var(--warning) 45%, var(--border)); } .said.answers { border-color: color-mix(in srgb, var(--positive) 50%, var(--border)); background: color-mix(in srgb, var(--positive) 5%, var(--surface)); }
.said > header { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-1) var(--space-2); font-size: var(--text-sm); margin-bottom: var(--space-1); } .said > header b { font-weight: 650; } .said > header a, .said > header .muted { color: var(--text-2); font-size: var(--text-xs); }
.said .badge.good { background: color-mix(in srgb, var(--positive) 14%, var(--surface)); color: var(--positive); }
.said > footer { display: flex; flex-wrap: wrap; gap: 0 var(--space-2); align-items: flex-start; margin-top: var(--space-1); } .said > footer details { flex: 0 1 auto; } .said > footer details[open] { flex: 1 0 100%; } .said > footer summary { color: var(--text-2); }
.answers-to { margin: var(--space-2) 0 0 var(--space-4); display: grid; gap: var(--space-2); }
.said ul.offered { margin: var(--space-2) 0 0; padding-left: 1.3em; font-size: var(--text-sm); color: var(--text-2); }
.clash { border: 1px solid color-mix(in srgb, var(--warning) 45%, var(--border)); border-radius: var(--radius-sm); padding: var(--space-3); font-size: var(--text-sm); } .clash p { margin: 0 0 var(--space-2); } .clash pre { margin: 0; max-height: 300px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: var(--text-sm)/1.5 var(--font-mono); }
.toast { position: fixed; left: 50%; bottom: max(24px, env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 50; max-width: min(560px, 92vw); padding: 10px var(--space-4); border-radius: var(--radius); background: var(--text); color: var(--bg); font-size: var(--text-sm); box-shadow: 0 6px 24px rgb(0 0 0 / .25); }
.busy { opacity: .55; pointer-events: none; }
@media (max-width: 900px) {
  /* One column: what an issue is comes right under its title, what it hangs together with after its text, the rest last. */
  .issue { display: flex; flex-direction: column; align-items: stretch; }
  .issue-main, .issue-side { display: contents; }
  .issue-main > * { order: 3; } .issue-main > [data-part=head] { order: 0; } .issue-main > [data-part=ask] { order: 1; }
  .issue-main > [data-part=refs], .issue-main > [data-part=talk], .issue-main > .comment-box { order: 5; }
  .props { order: 2; display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0 var(--space-3); border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); padding: var(--space-3) var(--space-3) 0; margin: var(--space-4) 0 0; font-size: var(--text-sm); }
  .relations { order: 4; margin: 0 0 var(--space-5); font-size: var(--text-sm); } .about { order: 6; border-top: 1px solid var(--border); padding-top: var(--space-4); font-size: var(--text-sm); }
}

/* ---- Text written in Markdown ---- */
.md { overflow-wrap: anywhere; } .md > :first-child { margin-top: 0; } .md > :last-child { margin-bottom: 0; }
.md p, .md ul, .md ol, .md pre, .md blockquote, .md .table, .md details { margin: 0 0 var(--space-3); }
.md h2, .md h3, .md h4, .md h5, .md h6 { font-weight: 650; line-height: 1.4; margin: var(--space-5) 0 var(--space-2); color: var(--text); } .md h2 { font-size: 1.15rem; } .md h3 { font-size: 1.05rem; } .md h4, .md h5, .md h6 { font-size: 1rem; }
.md ul, .md ol { padding-left: 1.5em; } .md li { margin: 2px 0; } .md li > p { margin: 0; } .md li > ul, .md li > ol { margin: 0; }
.md li.task { list-style: none; margin-left: -1.5em; padding-left: 1.6em; text-indent: -1.6em; } .md li.task > * { text-indent: 0; } .md li.task > p { display: inline; }
.md li.task > input { width: 17px; height: 17px; margin: 0 .4em 0 0; vertical-align: -3px; accent-color: var(--accent); } .md li.task > input[data-box] { cursor: pointer; }
.md pre { background: var(--surface-2); border-radius: var(--radius-sm); padding: var(--space-3); overflow-x: auto; } .md pre code { background: none; padding: 0; white-space: pre; overflow-wrap: normal; }
.md blockquote { border-left: 3px solid var(--border-strong); padding-left: var(--space-3); color: var(--text-2); }
.md .table { overflow-x: auto; } .md table { border-collapse: collapse; font-size: var(--text-sm); } .md th, .md td { border: 1px solid var(--border); padding: 5px var(--space-3); text-align: left; vertical-align: top; } .md th { background: var(--surface-2); font-weight: 600; } .md .right { text-align: right; } .md .center { text-align: center; }
.md details { border: 1px solid var(--border); border-radius: var(--radius-sm); padding: var(--space-2) var(--space-3); } .md summary { cursor: pointer; font-weight: 600; } .md details > :nth-child(2) { margin-top: var(--space-2); } .md details > :last-child { margin-bottom: 0; }
.md hr { border: 0; border-top: 1px solid var(--border); margin: var(--space-4) 0; } .md img { max-width: 100%; max-height: 480px; border-radius: var(--radius-sm); border: 1px solid var(--border); display: block; }
.md .picture { display: inline-block; } .md .issue-key { font-weight: 500; white-space: nowrap; } .md .issue-key.closed { color: var(--text-2); text-decoration: line-through; text-decoration-color: var(--text-3); }
`;
