import type { IssuePull, IssueState } from "@artifact/shared";
import { raw } from "hono/html";
import { ISSUES } from "../words.tsx";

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
export const SAID = raw(`<svg width="13" height="13" aria-hidden="true"><use href="#i-said"/></svg>`);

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
