import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { Icon } from "./icon.tsx";
import { STYLES, TOKENS } from "./styles.ts";

export { TOKENS } from "./styles.ts";
export { formatTime, Time } from "./time.tsx";

interface PageViewer {
  name: string;
  role: "root" | "viewer";
  csrf: string;
  /** Notifications not read yet. */
  unread?: number;
  /** For the owner: how many issues wait for a decision. */
  deciding?: number;
}

/** A page of the site itself, with a header that leads everywhere. What people publish is shown by pages/screens/viewer.tsx. */
export function Page(props: {
  title: string;
  viewer?: PageViewer;
  passkeys?: boolean;
  narrow?: boolean;
  /** Wider than a text: a list with much beside each line, or a board. */
  width?: "wide" | "full";
  /** Scripts of this page, from /assets. */
  scripts?: string[];
  lang?: string;
  children: Child;
}) {
  const { viewer, width } = props;
  return (
    <html lang={props.lang ?? "en"}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="referrer" content="same-origin" />
        {viewer && <meta name="csrf" content={viewer.csrf} />}
        <title>{props.title}</title>
        <style>{raw(TOKENS + STYLES)}</style>
        {props.passkeys && <script src="/assets/passkey.js" defer></script>}
        <script src="/assets/ui.js" defer></script>
        {props.scripts?.map((src) => (
          <script src={src} defer></script>
        ))}
      </head>
      <body>
        <header class="top">
          <div class={`top-inner${width ? ` ${width}` : ""}`}>
            <a class="brand" href="/">
              Artifacts
            </a>
            {viewer && <Navigation viewer={viewer} />}
          </div>
        </header>
        <main class={width}>{props.narrow ? <div class="narrow">{props.children}</div> : props.children}</main>
      </body>
    </html>
  );
}

/** Where somebody who is signed in can go from every page. */
function Navigation({ viewer }: { viewer: PageViewer }) {
  return (
    <>
      <form class="top-search" method="get" action="/search" role="search">
        <input type="search" name="q" placeholder="Search pages" aria-label="Search pages" />
      </form>
      <a href="/activity" class="top-link">
        Activity
      </a>
      <IssuesLink deciding={viewer.deciding ?? 0} />
      <Bell unread={viewer.unread} />
      <details class="menu" data-menu>
        <summary>
          <span class="avatar" aria-hidden="true">
            {initials(viewer.name)}
          </span>
          <span>{viewer.name}</span>
        </summary>
        <div class="menu-panel">
          <div class="menu-who">{viewer.role === "root" ? "Owner" : "Viewer"}</div>
          <a href="/activity">Activity</a>
          <a href="/account">Account</a>
          {viewer.role === "root" && <a href="/settings">Settings</a>}
          <hr />
          <form method="post" action="/auth/logout">
            <CsrfField token={viewer.csrf} />
            <button type="submit">Sign out</button>
          </form>
        </div>
      </details>
    </>
  );
}

/** The way to the issues, with how many wait for the owner to decide something. */
function IssuesLink({ deciding: n }: { deciding: number }) {
  return (
    <a
      href="/issues"
      class="bell issues-link"
      data-part="issues-link"
      aria-label={n ? `Issues, ${n} need your decision` : "Issues"}
      title={n ? `Issues: ${n} need your decision` : "Issues"}
    >
      <Icon size={18}>
        <circle cx="12" cy="12" r="9" />
        <path d="M8.5 12.2l2.4 2.4 4.6-5" />
      </Icon>
      <span class="issues-word">Issues</span>
      {n > 0 && <span class="bell-count warn">{n > 99 ? "99+" : n}</span>}
    </a>
  );
}

/** The bell that leads to the notifications, with how many are unread. */
export function Bell(props: { unread?: number; class?: string }) {
  const n = props.unread ?? 0;
  return (
    <a
      href="/notifications"
      class={props.class ?? "bell"}
      aria-label={n ? `Notifications, ${n} unread` : "Notifications"}
      title="Notifications"
    >
      <Icon size={18}>
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </Icon>
      {n > 0 && <span class="bell-count">{n > 99 ? "99+" : n}</span>}
    </a>
  );
}

/** "AB" for "Alex Berg", "S" for "Sam". */
function initials(name: string): string {
  const [first = "", second = ""] = name.trim().split(/\s+/);
  return (first.charAt(0) + second.charAt(0)).toUpperCase() || "?";
}

export function CsrfField(props: { token: string }) {
  return <input type="hidden" name="csrf" value={props.token} />;
}
