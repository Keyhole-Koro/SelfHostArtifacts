export const VIEWER_STYLES = `
html, body { height: 100%; margin: 0; }
body { display: flex; flex-direction: column; background: var(--bg); color: var(--text); font: 400 var(--text-sm)/1.4 var(--font-sans); }
a { color: inherit; text-decoration: none; }
.bar { height: 48px; flex-shrink: 0; display: flex; align-items: center; gap: var(--space-2); padding: 0 var(--space-3); border-bottom: 1px solid var(--border); background: var(--bg); overflow: hidden; }
.divider { width: 1px; height: 20px; background: var(--border); flex: none; }
.crumbs { display: flex; align-items: baseline; gap: var(--space-1); min-width: 6em; flex: 0 1 auto; overflow: hidden; white-space: nowrap; }
.crumbs a { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; max-width: 14em; flex: 0 1 auto; min-width: 2em; }
.crumbs a:hover { color: var(--text); text-decoration: underline; }
.crumbs .sep { color: var(--text-3); flex: none; }
.crumbs .title { font-weight: 650; color: var(--text); overflow: hidden; text-overflow: ellipsis; min-width: 3em; flex: 0 1 auto; }
.meta { color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 0 1 auto; font-variant-numeric: tabular-nums; }
.badge { font-size: var(--text-xs); font-weight: 600; padding: 1px var(--space-2); border-radius: 999px; background: color-mix(in srgb, var(--warning) 14%, var(--surface)); color: var(--warning); white-space: nowrap; flex: none; }
.badge.public { background: var(--accent-soft); color: var(--accent); }
.spacer { flex: 1 1 0; min-width: var(--space-2); }
.tools { display: flex; align-items: center; gap: var(--space-1); flex: none; }
.tool { display: inline-flex; align-items: center; gap: var(--space-1); color: var(--text-2); padding: 5px var(--space-2); border-radius: var(--radius-sm); cursor: pointer; white-space: nowrap; border: 0; background: none; font: inherit; }
.tool:hover { background: var(--surface-2); color: var(--text); }
.tool.icon { padding: 5px 8px; font-size: var(--text-md); line-height: 1; }
.tool.primary { background: var(--accent); color: var(--accent-text); font-weight: 600; padding: 5px var(--space-3); }
.tool.primary:hover { background: color-mix(in srgb, var(--accent) 88%, var(--text)); color: var(--accent-text); }
.tool.on { color: var(--accent); }
.tool svg { flex: none; }
.count { font-size: var(--text-xs); font-weight: 600; min-width: 18px; padding: 0 5px; border-radius: 999px; background: var(--surface-2); color: var(--text-2); border: 1px solid var(--border); text-align: center; line-height: 16px; }
.bell { position: relative; } .bell-count { position: absolute; top: 0; right: 0; min-width: 15px; padding: 0 3px; border-radius: 999px; background: var(--negative); color: #fff; font-size: 10px; font-weight: 700; line-height: 15px; text-align: center; }
details { position: relative; }
summary { list-style: none; }
summary::-webkit-details-marker { display: none; }
.panel { position: fixed; right: var(--space-3); top: 52px; z-index: 5; width: min(380px, calc(100vw - 24px)); max-height: calc(100vh - 64px); overflow: auto; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: 0 6px 24px rgb(0 0 0 / 0.14); padding: var(--space-1); }
.panel p { margin: 0; color: var(--text-2); }
.panel h3 { margin: var(--space-2) 0 0; font-size: var(--text-xs); color: var(--text-2); font-weight: 600; }
.hist .panel { width: min(460px, calc(100vw - 24px)); }
.hist .row { display: grid; grid-template-columns: auto 1fr auto; gap: var(--space-1) var(--space-3); align-items: baseline; padding: var(--space-2) var(--space-3); border-radius: var(--radius-sm); }
.hist .row:hover { background: var(--surface-2); }
.hist .row.current { background: var(--accent-soft); }
.hist .row .v { font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }
.hist .row .who { color: var(--text-2); overflow-wrap: anywhere; }
.hist-icon { display: none; }
.hist .row .diff { color: var(--accent); font-size: var(--text-xs); }
.hist .compare { display: block; border-top: 1px solid var(--border); margin-top: var(--space-1); padding: var(--space-2) var(--space-3); color: var(--accent); }
.more-panel > details { border-bottom: 1px solid var(--border); }
.more-panel > details > summary { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3); cursor: pointer; color: var(--text); font-weight: 500; border-radius: var(--radius-sm); }
.more-panel > details > summary:hover { background: var(--surface-2); }
.more-panel > details > summary::after { content: "▸"; margin-left: auto; color: var(--text-3); }
.more-panel > details[open] > summary::after { content: "▾"; }
.more-panel .sect { display: grid; gap: var(--space-2); padding: var(--space-1) var(--space-3) var(--space-3); }
.more-panel .item { display: flex; width: 100%; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3); border-radius: var(--radius-sm); color: var(--text); background: none; border: 0; font: inherit; text-align: left; cursor: pointer; }
.more-panel .item:hover { background: var(--surface-2); }
.sect form { margin: 0; }
.sect .row { display: flex; gap: var(--space-2); align-items: center; }
.sect input[type=text], .sect select { flex: 1; min-width: 0; font: inherit; padding: 5px var(--space-2); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); }
.sect button { font: inherit; padding: 4px var(--space-3); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); cursor: pointer; white-space: nowrap; }
.sect button:hover { background: var(--surface-2); }
.sect button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
.sect button.danger { color: var(--negative); }
.sect .choice { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-3); color: var(--text-2); }
.sect .choice label { display: inline-flex; gap: var(--space-1); align-items: center; cursor: pointer; }
.sect .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.sect .modes { display: grid; gap: var(--space-2); }
.sect .mode { display: flex; gap: var(--space-2); align-items: flex-start; cursor: pointer; }
.sect .mode input[type=radio] { flex: none; width: 16px; height: 16px; margin: 3px 0 0; accent-color: var(--accent); }
.sect .people { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-1); }
.sect .people li { display: flex; align-items: center; gap: var(--space-2); }
.sect .people li > span:first-child { flex: 1; color: var(--text); }
.sect .people button { border: 0; background: none; padding: 0 4px; color: var(--text-2); }
.sect .chips-edit { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--space-1); }
.sect .chips-edit li { display: flex; align-items: center; gap: 2px; }
.sect .chips-edit button { border: 0; background: none; color: var(--text-2); padding: 0 2px; }
.sect .suggest { display: flex; flex-wrap: wrap; gap: var(--space-1); align-items: center; color: var(--text-2); font-size: var(--text-xs); }
.sect .suggest button { border: 0; padding: 0 var(--space-2); border-radius: 999px; background: var(--surface-2); color: var(--text-2); font-size: var(--text-xs); line-height: 1.6; }
.sect .suggest button:hover { background: var(--accent-soft); color: var(--accent); }
.sect .link { display: flex; gap: var(--space-2); }
.muted { color: var(--text-2); }
.small { font-size: var(--text-xs); }
.old-strip { flex: none; padding: var(--space-2) var(--space-4); background: color-mix(in srgb, var(--warning) 12%, var(--surface)); color: var(--warning); border-bottom: 1px solid var(--border); }
.old-strip a { color: var(--accent); text-decoration: underline; }
.fill-bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-3); padding: var(--space-2) var(--space-4); background: var(--surface); border-top: 1px solid var(--border); box-shadow: 0 -2px 8px rgb(0 0 0 / 0.06); }
.fill-bar[hidden] { display: none; }
.fill-bar .fill-status { flex: 1; min-width: 12em; color: var(--text-2); font-size: var(--text-sm); }
.fill-bar .fill-status.error { color: var(--negative); }
.fill-bar button { font: inherit; font-size: var(--text-sm); padding: 5px var(--space-4); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); cursor: pointer; }
.fill-bar button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); font-weight: 600; }
.fill-bar button:disabled { opacity: 0.6; cursor: default; }
iframe { flex: 1; width: 100%; min-width: 0; border: 0; background: #fff; }
.main { flex: 1; display: flex; min-height: 0; position: relative; }
.frame-col { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.side { display: none; width: 280px; flex-shrink: 0; overflow: auto; border-right: 1px solid var(--border); background: var(--surface); padding: var(--space-3) var(--space-2) var(--space-6); }
body.with-side .side { display: block; }
.side .site { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); padding: 0 var(--space-2); }
.side .site > a { color: var(--text-2); font-size: var(--text-xs); }
.side .site > a:first-child { font-weight: 650; color: var(--text); font-size: var(--text-sm); }
.side .site > a:hover { text-decoration: underline; }
.side form { margin: var(--space-2) var(--space-1) var(--space-3); }
.side input[type=search] { width: 100%; box-sizing: border-box; font: inherit; padding: 5px var(--space-3); border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--text); }
.side .proj { display: flex; align-items: center; gap: var(--space-1); padding: var(--space-1) var(--space-2); border-radius: var(--radius-sm); }
.side .proj.current { background: var(--accent-soft); }
.side .proj > a { font-weight: 650; font-size: var(--text-md); color: var(--text); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.side .proj.current > a { color: var(--accent); }
.side .proj > a:hover { text-decoration: underline; }
.side .switch > summary { cursor: pointer; color: var(--text-2); padding: 2px 6px; border-radius: var(--radius-sm); }
.side .switch > summary:hover { background: var(--surface-2); color: var(--text); }
.side .switch .panel { position: absolute; left: auto; right: 0; top: calc(100% + 4px); width: 240px; }
.side .switch .panel a { display: block; padding: var(--space-2) var(--space-3); border-radius: var(--radius-sm); color: var(--text); }
.side .switch .panel a:hover { background: var(--surface-2); }
.side .switch .panel a.current { color: var(--accent); font-weight: 600; }
.side .links { display: flex; flex-wrap: wrap; gap: 0 var(--space-3); padding: 2px var(--space-2) var(--space-3); font-size: var(--text-xs); }
.side .links a { color: var(--text-2); }
.side .links a:hover { color: var(--text); text-decoration: underline; }
.side .tree .node a { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.mention-list { list-style: none; margin: 0; padding: var(--space-1); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); box-shadow: 0 4px 12px rgb(0 0 0 / 0.15); min-width: 180px; }
.mention-list li { padding: 4px var(--space-2); border-radius: var(--radius-sm); cursor: pointer; }
.mention-list li.on, .mention-list li:hover { background: var(--accent-soft); color: var(--accent); }
.c-body .mention { color: var(--accent); font-weight: 600; }
.comments { display: none; width: 340px; flex-shrink: 0; overflow: auto; border-left: 1px solid var(--border); background: var(--surface); padding: var(--space-3); }
body.with-comments .comments { display: block; }
.comments h2 { font-size: var(--text-sm); margin: 0 0 var(--space-1); }
.comments .hint { margin: 0 0 var(--space-3); color: var(--text-2); font-size: var(--text-xs); }
.comments textarea { width: 100%; box-sizing: border-box; min-height: 64px; font: inherit; padding: var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg); color: var(--text); resize: vertical; }
.comments button { font: inherit; padding: 3px var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); cursor: pointer; }
.comments button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
.comments button.quiet { border-color: transparent; background: none; color: var(--text-2); padding: 3px var(--space-1); }
.comments button.quiet:hover { color: var(--negative); }
.comments blockquote { margin: 0 0 var(--space-2); padding: 2px var(--space-2); border-left: 3px solid var(--warning); color: var(--text-2); cursor: pointer; white-space: pre-wrap; }
.c-new { display: grid; gap: var(--space-2); margin-bottom: var(--space-4); }
.c-new button { justify-self: end; }
.thread { border: 1px solid var(--border); border-radius: var(--radius); padding: var(--space-2) var(--space-3); margin: 0 0 var(--space-3); background: var(--bg); }
.thread.flash { outline: 2px solid var(--accent); }
.thread.settled { opacity: 0.75; }
.c-head { color: var(--text-2); font-size: var(--text-xs); display: flex; gap: var(--space-1); align-items: baseline; flex-wrap: wrap; }
.c-head strong { color: var(--text); }
.c-body { white-space: pre-wrap; word-break: break-word; margin: 2px 0 var(--space-2); }
.reply { border-top: 1px solid var(--border); padding-top: var(--space-2); }
.c-actions { display: flex; gap: var(--space-2); align-items: flex-start; flex-wrap: wrap; }
.c-actions details { flex: 1; } .c-actions summary { cursor: pointer; color: var(--accent); }
.c-actions details form { display: grid; gap: var(--space-2); margin-top: var(--space-2); }
.c-actions form { margin: 0; }
.settled-list summary { cursor: pointer; color: var(--text-2); margin-bottom: var(--space-2); }
.sel-btn { position: absolute; right: 16px; top: 12px; z-index: 2; font: inherit; font-weight: 600; padding: 6px var(--space-3); border: 1px solid var(--accent); border-radius: 999px; background: var(--accent); color: var(--accent-text); box-shadow: 0 2px 10px rgb(0 0 0 / 0.2); cursor: pointer; }
body.with-comments .sel-btn { right: 356px; }
.phone-only { display: none; }
@media (max-width: 1100px) { .meta { display: none; } }
@media (max-width: 760px) { .chips, .bar .badge:not(.keep) { display: none; } }
@media (max-width: 640px) {
  .bar { padding: 0 var(--space-2); gap: 2px; }
  .label, .crumbs a, .crumbs .sep, .watch-bar, .divider { display: none; }
  .tool { padding: 5px 7px; }
  .phone-only { display: block; }
  .hist-icon { display: inline-flex; }
  body.with-side .side { position: fixed; top: 48px; bottom: 0; left: 0; z-index: 4; width: min(300px, 85vw); box-shadow: 0 4px 16px rgb(0 0 0 / 0.2); }
  body.with-comments .comments { position: fixed; top: 48px; bottom: 0; right: 0; z-index: 4; width: min(340px, 92vw); box-shadow: 0 4px 16px rgb(0 0 0 / 0.2); }
  body.with-comments .sel-btn { right: 16px; }
  .panel { left: 8px; right: 8px; width: auto; }
}
`;
