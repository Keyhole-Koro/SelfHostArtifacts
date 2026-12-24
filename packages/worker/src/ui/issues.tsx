/** The pieces that the issues' pages are made of. */
import {
  type IssueCommentView,
  type IssuePull,
  type IssueQuestion,
  type IssueState,
  type IssueSummary,
  isClosed,
  STATE_NAMES,
} from "@artifact/shared";
import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { ISSUES } from "../words/issues.tsx";
import { CsrfField, Time } from "./layout.tsx";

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

/** The icons, drawn once per page and used by name: a list has hundreds of them. */
const SYMBOLS = (() => {
  const ring = 'fill="none" stroke="currentColor" stroke-width="1.6"';
  const cut = 'class="st-cut" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  const line = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
  const symbol = (id: string, inner: string, size = 14) =>
    `<symbol id="${id}" viewBox="0 0 ${size} ${size}">${inner}</symbol>`;
  const bars = (p: number) =>
    [4, 7.5, 11]
      .map(
        (h, k) =>
          `<rect x="${1.5 + k * 4.2}" y="${12.5 - h}" width="2.8" height="${h}" rx=".8" fill="currentColor"${k >= 5 - p ? ' opacity=".28"' : ""}/>`,
      )
      .join("");
  return raw(
    `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${[
      symbol("st-backlog", `<circle cx="7" cy="7" r="5.6" ${ring} stroke-dasharray="1.9 1.6"/>`),
      symbol("st-todo", `<circle cx="7" cy="7" r="5.6" ${ring}/>`),
      symbol(
        "st-in_progress",
        `<circle cx="7" cy="7" r="5.6" ${ring}/><path d="M7 3.6a3.4 3.4 0 0 1 0 6.8z" fill="currentColor"/>`,
      ),
      symbol(
        "st-in_review",
        `<circle cx="7" cy="7" r="5.6" ${ring}/><path d="M7 7V3.6A3.4 3.4 0 1 1 3.6 7z" fill="currentColor"/>`,
      ),
      symbol(
        "st-done",
        `<circle cx="7" cy="7" r="6.4" fill="currentColor"/><path d="M4.3 7.2l1.9 1.9 3.6-3.9" ${cut}/>`,
      ),
      symbol("st-canceled", `<circle cx="7" cy="7" r="6.4" fill="currentColor"/><path d="M5 5l4 4M9 5l-4 4" ${cut}/>`),
      symbol(
        "pri-1",
        `<rect x="1" y="1" width="12" height="12" rx="3" fill="currentColor"/><path d="M7 3.8v3.8M7 10.1v.1" class="st-cut" stroke-width="1.7" stroke-linecap="round"/>`,
      ),
      ...[2, 3, 4].map((p) => symbol(`pri-${p}`, bars(p))),
      symbol(
        "i-pull",
        `<g ${line}><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M6 9v6M18 15V9a3 3 0 0 0-3-3h-3"/></g>`,
        24,
      ),
      symbol("i-said", `<path d="M21 12a8 8 0 0 1-8 8H4l2.2-3A8 8 0 1 1 21 12z" ${line}/>`, 24),
    ].join("")}</svg>`,
  );
})();

export function Symbols() {
  return SYMBOLS;
}

export function StateIcon(props: { state: IssueState }) {
  return raw(
    `<svg class="st st-${props.state}" width="15" height="15" aria-hidden="true"><use href="#st-${props.state}"/></svg>`,
  );
}

export function PriorityIcon(props: { priority: number }) {
  const p = props.priority;
  if (!p) return null;
  const name = ISSUES.priorities[p]!;
  return raw(
    `<svg class="pri pri-${p}" width="14" height="14" role="img" aria-label="${name}"><title>${name}</title><use href="#pri-${p}"/></svg>`,
  );
}

const PULL = raw(`<svg width="13" height="13" aria-hidden="true"><use href="#i-pull"/></svg>`);

const SAID = raw(`<svg width="13" height="13" aria-hidden="true"><use href="#i-said"/></svg>`);

/** "App#251" for a pull request, "App@1a2b3c4" for a commit, else the address without its scheme. */
export function shortAddress(url: string): string {
  const m = /^https:\/\/[^/]+\/[^/]+\/([^/]+)\/(?:pull\/(\d+)|commit\/([0-9a-f]{7,}))/.exec(url);
  return m
    ? m[2]
      ? `${m[1]}#${m[2]}`
      : `${m[1]}@${m[3]!.slice(0, 7)}`
    : url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

export function PullBadge(props: { pull: IssuePull; long?: boolean }) {
  const p = props.pull;
  const name = shortAddress(p.url);
  return (
    <a
      class={`pr pr-${p.state ?? "unknown"}`}
      href={p.url}
      target="_blank"
      rel="noopener noreferrer"
      title={`${p.title ?? name}${p.state ? ` (${p.state})` : ""}`}
    >
      {PULL}
      {props.long ? name : name.slice(name.indexOf("#"))}
    </a>
  );
}

function Progress(props: { done: number; total: number; what: string }) {
  return (
    <span class="prog" title={`${props.done} of ${props.total} ${props.what}`}>
      <i style={`--p:${Math.round((100 * props.done) / Math.max(props.total, 1))}%`}></i>
      {props.done}/{props.total}
    </span>
  );
}

/** The pull requests a row has room for: those still open first, then the newest. */
const PULLS = 3;
const RANK = { open: 0, draft: 0, merged: 1, closed: 2 } as const;
const rank = (p: IssuePull) => (p.state ? RANK[p.state] : 1);

/** What hangs on an issue, in a row or on a card. */
export function IssueMeta(props: { issue: IssueSummary }) {
  const i = props.issue;
  const pulls = i.pulls.length > PULLS ? [...i.pulls].reverse().sort((a, b) => rank(a) - rank(b)) : i.pulls;
  return (
    <span class="imeta">
      <PriorityIcon priority={i.priority} />
      {i.decision_since && <span class="waits">{ISSUES.waits}</span>}
      {i.blocked_by.length > 0 && (
        <span class="blocked" title={`Blocked by ${i.blocked_by.join(", ")}`}>
          blocked
        </span>
      )}
      {i.milestone && <span class="lab mile">{i.milestone}</span>}
      {i.labels.map((l) => (
        <span class="lab">{l}</span>
      ))}
      {i.parts && <Progress {...i.parts} what="parts done" />}
      {i.boxes && <Progress {...i.boxes} what="boxes ticked" />}
      {pulls.slice(0, PULLS).map((p) => (
        <PullBadge pull={p} />
      ))}
      {pulls.length > PULLS && <span title={ISSUES.morePulls(pulls.length - PULLS)}>+{pulls.length - PULLS}</span>}
      {i.comments > 0 && (
        <span class="said-n" title={ISSUES.commentsN(i.comments)}>
          {SAID}
          {i.comments}
        </span>
      )}
      <Time iso={i.closed_at ?? i.updated_at} />
    </span>
  );
}

/** The state's icon; for who may change it, a button that offers the states (ui/issues-client.ts). */
export function StateButton(props: { issue: Pick<IssueSummary, "key" | "state">; can: boolean }) {
  const name = STATE_NAMES[props.issue.state];
  if (!props.can) {
    return (
      <span class="st-btn" title={name}>
        <StateIcon state={props.issue.state} />
      </span>
    );
  }
  return (
    <button
      type="button"
      class="st-btn"
      data-state-of={props.issue.key}
      data-state={props.issue.state}
      title={name}
      aria-label={`${props.issue.key}: ${name}. Change`}
      aria-haspopup="menu"
    >
      <StateIcon state={props.issue.state} />
    </button>
  );
}

export function IssueRowItem(props: { issue: IssueSummary; can: boolean }) {
  const i = props.issue;
  return (
    <li class="irow">
      <StateButton issue={i} can={props.can} />
      <span class="ikey">{i.key}</span>
      <a class="ititle" href={`/issues/${i.key}`}>
        {i.title}
      </a>
      <IssueMeta issue={i} />
    </li>
  );
}

export function IssueCard(props: { issue: IssueSummary; can: boolean }) {
  const i = props.issue;
  return (
    <li class="card-issue" draggable={props.can} data-key={i.key}>
      <span class="top-line">
        <span class="ikey">{i.key}</span>
        <StateButton issue={i} can={props.can} />
      </span>
      <a class="ititle" href={`/issues/${i.key}`} draggable={false}>
        {i.title}
      </a>
      <IssueMeta issue={i} />
    </li>
  );
}

/** Issues in a state. With `fold`, folded or not as the reader left them (data-fold). */
export function IssueGroup(props: {
  state: IssueState;
  n: number;
  open: boolean;
  fold: boolean;
  add?: string;
  children?: Child;
}) {
  return (
    <details class="group" data-fold={props.fold ? `state-${props.state}` : undefined} open={props.open}>
      <summary>
        <StateIcon state={props.state} />
        {STATE_NAMES[props.state]} <span class="n">{props.n}</span>
        {props.add && (
          <a
            class="add"
            href={props.add}
            title={`${ISSUES.newIssue}: ${STATE_NAMES[props.state]}`}
            aria-label={`${ISSUES.newIssue}: ${STATE_NAMES[props.state]}`}
          >
            +
          </a>
        )}
      </summary>
      {props.children}
    </details>
  );
}

/**
 * Where the owner decides one question: the choices, if it came with some, and room for a word of their own. The form
 * says which question it is to, and as of when, so that an answer never lands on another one.
 */
export function AnswerForm(props: { issueKey: string; question?: IssueQuestion; csrf: string; back?: string }) {
  const q = props.question;
  const choices = q?.choices ?? [];
  return (
    <form class="answer" method="post" action={`/issues/${props.issueKey}/comments`} data-send>
      <CsrfField token={props.csrf} />
      <input type="hidden" name="decides" value="1" />
      {q && <input type="hidden" name="reply_to" value={q.id} />}
      {q && <input type="hidden" name="as_of" value={q.as_of} />}
      {props.back && <input type="hidden" name="back" value={props.back} />}
      {choices.length > 0 && (
        <div class="choices" role="radiogroup">
          {choices.map((c) => (
            <label>
              <input type="radio" name="choice" value={c} data-draft={`pick:${q!.id}:${q!.as_of}`} /> {c}
            </label>
          ))}
        </div>
      )}
      <textarea
        name="body"
        rows={1}
        placeholder={choices.length ? ISSUES.answerPlaceholder : ISSUES.answerPlaceholderBare}
        aria-label={ISSUES.answerPlaceholderBare}
        data-draft={`answer:${q?.id ?? props.issueKey}`}
      ></textarea>
      <div class="row">
        <button type="submit" class="primary">
          {ISSUES.answer}
        </button>
        <button type="submit" class="quiet" name="settle" value="1" formnovalidate>
          {ISSUES.nothingToDecide}
        </button>
      </div>
    </form>
  );
}

/** A text to write in Markdown: with pictures (pasted, dropped or picked) and a preview, which its script adds. */
export function Writer(props: {
  name: string;
  project: string;
  value?: string;
  placeholder?: string;
  label: string;
  draft?: string;
  rows?: number;
  required?: boolean;
  submit: Child;
  children?: Child;
}) {
  return (
    <>
      <textarea
        name={props.name}
        rows={props.rows ?? 3}
        placeholder={props.placeholder}
        aria-label={props.label}
        required={props.required}
        data-upload={props.project}
        data-draft={props.draft}
      >
        {/* A line break right after the tag is not a part of the text. */}
        {props.value ? `\n${props.value}` : ""}
      </textarea>
      <div class="preview md" data-preview hidden></div>
      {props.children}
      <div class="buttons">
        {props.submit}
        <button type="button" class="quiet" data-toggle-preview data-write={ISSUES.write} hidden>
          {ISSUES.preview}
        </button>
        <label class="pictures" hidden>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple data-pick />
          {ISSUES.picture}
        </label>
      </div>
    </>
  );
}

export function authorOf(c: Pick<IssueCommentView, "author" | "agent_of">): string {
  return c.agent_of ? `${c.agent_of}'s agent (${c.author})` : c.author;
}

/** An issue in a short list of another one's page. */
export function LinkedIssue(props: { issue: { key: string; title: string; state: IssueState }; remove?: Child }) {
  const i = props.issue;
  return (
    <li class={isClosed(i.state) ? "closed" : undefined}>
      <span title={STATE_NAMES[i.state]}>
        <StateIcon state={i.state} />
      </span>
      <a href={`/issues/${i.key}`}>
        <span class="ikey">{i.key}</span> {i.title}
      </a>
      {props.remove}
    </li>
  );
}
