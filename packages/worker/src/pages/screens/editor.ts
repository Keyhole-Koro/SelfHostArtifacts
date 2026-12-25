// What the two editors share: the frame around that of a Markdown page (edit.tsx) and that of HTML source (edit-source.tsx).

export const EDIT_STYLES = `
html, body { height: 100%; margin: 0; }
body { display: flex; flex-direction: column; background: var(--bg); color: var(--text); font: 400 var(--text-sm)/1.4 var(--font-sans); }
.bar { flex-shrink: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3); border-bottom: 1px solid var(--border); }
.bar input[name=title] { flex: 1; min-width: 180px; font: 600 var(--text-md) var(--font-sans); padding: 6px var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); }
.bar select, .bar button, .bar a.btn { font: inherit; padding: 6px var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); text-decoration: none; cursor: pointer; }
.bar button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text, #fff); }
.status { color: var(--text-2); min-width: 0; }
.status.error { color: var(--negative, #c0362c); }
.who { color: var(--accent); font-weight: 600; min-width: 0; }
iframe { flex: 1; width: 100%; border: 0; background: #fff; }
@media (prefers-color-scheme: dark) { iframe { background: #1c1c1b; } }
`;

/** The title if the person changed it. Otherwise none is sent, and one given meanwhile stays. */
export const NEW_TITLE = `const newTitle = () => { const t = document.getElementById("title"); return t.value === t.defaultValue ? undefined : t.value; };
`;
