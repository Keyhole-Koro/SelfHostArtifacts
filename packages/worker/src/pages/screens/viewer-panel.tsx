import { type IssueState, STATE_NAMES } from "@artifact/shared";
import type { PathRestriction } from "../../access/restrictions.ts";
import { CsrfField, formatTime, Time } from "../../ui/layout.tsx";
import type { ListedComment, Thread } from "../comments.ts";
import type { MarkdownPage } from "../lists.ts";
import type { LinkedPage } from "../search.ts";
import { SHARE_DAYS } from "../share.ts";
import type { ArtifactRow } from "../store.ts";
import { siblingsOf, type TreeRow } from "../tree.ts";
import { COMMENTS, PANELS, VIEWER, WHO } from "../viewer-words.tsx";
import { parentChoices, TemplateChoice } from "./choices.tsx";
import { projectHref } from "./list-parts.tsx";

/** Watching a page: a toggle, or a note that the whole project is watched. */
export function WatchControl(props: {
  id: string;
  project: string | null;
  page: boolean;
  projectWide: boolean;
  csrf: string;
  class: string;
}) {
  const t = VIEWER;
  if (props.projectWide && !props.page && props.project) {
    return (
      <a
        class={`tool on ${props.class}`}
        href={projectHref(props.project)}
        title={t.watchingProjectTitle(props.project)}
      >
        {t.watchingProject(props.project)}
      </a>
    );
  }
  return (
    <form method="post" action="/watch" style="margin:0" class={props.class === "item" ? undefined : props.class}>
      <CsrfField token={props.csrf} />
      <input type="hidden" name="page" value={props.id} />
      <input type="hidden" name="on" value={props.page ? "0" : "1"} />
      <button
        type="submit"
        class={`${props.class === "item" ? "item" : "tool"}${props.page ? " on" : ""}`}
        title={props.page ? t.stopTitle : t.watchTitle}
      >
        {props.page ? `✓ ${t.watching}` : t.watch}
      </button>
    </form>
  );
}

/** Writing a new page under this one, or beside it. */
export function NewPageForm(props: {
  id: string;
  parent: string | null;
  project: string | null;
  isHome: boolean;
  templates: MarkdownPage[];
  csrf: string;
}) {
  const t = VIEWER;
  return (
    <form method="post" action="/new" class="sect" style="padding:0">
      <CsrfField token={props.csrf} />
      {props.project && <input type="hidden" name="project" value={props.project} />}
      <input name="title" type="text" required maxlength={200} placeholder={t.title} aria-label={t.newTitle} />
      {!props.isHome && (
        <div class="choice">
          <label>
            <input type="radio" name="parent" value={props.id} checked /> {t.under}
          </label>
          <label>
            <input type="radio" name="parent" value={props.parent ?? "-"} /> {t.beside}
          </label>
        </div>
      )}
      {props.isHome && <input type="hidden" name="parent" value={props.id} />}
      <div class="row">
        <TemplateChoice pages={props.templates} />
        <button type="submit" class="primary">
          {t.startWriting}
        </button>
      </div>
    </form>
  );
}

export function ShareSection(props: {
  id: string;
  artifact: ArtifactRow;
  shareUrl: string | undefined;
  bypass: boolean;
  csrf: string;
}) {
  const { id, artifact, shareUrl, csrf } = props;
  const t = PANELS;
  const action = (path: string, label: string, cls = "") => (
    <form method="post" action={`/a/${id}/share${path}`}>
      <CsrfField token={csrf} />
      <button type="submit" class={cls || undefined}>
        {label}
      </button>
    </form>
  );
  const days = shareUrl ? Math.ceil((Date.parse(artifact.share_expires_at!) - Date.now()) / 864e5) : 0;
  return shareUrl ? (
    <>
      <p>{t.shareOn}</p>
      {props.bypass && (
        <p class="small" style="color:var(--warning)">
          {t.shareBypass}
        </p>
      )}
      {artifact.set_id && <p class="muted small">{t.shareSet}</p>}
      <div class="link">
        <input id="share-url" type="text" readonly value={shareUrl} aria-label={t.publicLinkLabel} />
        <button type="button" id="share-copy">
          {t.copy}
        </button>
      </div>
      <p>
        {t.openUntil(
          <time datetime={artifact.share_expires_at!} data-exact>
            {formatTime(artifact.share_expires_at!)}
          </time>,
          t.daysLeft(days),
        )}
      </p>
      <div class="actions">
        {action("", t.extend(SHARE_DAYS))}
        {action("/reset", t.newLink)}
        {action("/off", t.turnOff, "danger")}
      </div>
    </>
  ) : (
    <>
      <p>{t.shareOff(SHARE_DAYS)}</p>
      {props.bypass && (
        <p class="small" style="color:var(--warning)">
          {t.shareBypass}
        </p>
      )}
      {artifact.set_id && <p class="muted small">{t.shareSet}</p>}
      <div class="actions">{action("", t.create, "primary")}</div>
    </>
  );
}

/** The comments beside a page: open threads first, then the settled ones folded. */
export function CommentsPanel(props: {
  id: string;
  threads: Thread[];
  shown: number;
  csrf: string;
  canWrite: boolean;
  canSettle: (t: Thread) => boolean;
  canDelete: (c: ListedComment) => boolean;
}) {
  const { id, threads, csrf } = props;
  const t = COMMENTS;
  const open = threads.filter((x) => !x.first.resolved_at),
    settled = threads.filter((x) => x.first.resolved_at);
  const one = (c: ListedComment, reply: boolean) => (
    <div class={reply ? "reply" : undefined}>
      <div class="c-head">
        <strong>{c.author_device && c.agent_of ? WHO.agent(c.agent_of, c.author_name) : c.author_name}</strong> ·{" "}
        <Time iso={c.created_at} />
        {c.version !== props.shown && <> · {t.onVersion(c.version)}</>}
      </div>
      <div class="c-body">{c.body}</div>
    </div>
  );
  const remove = (c: ListedComment, reply: boolean) =>
    props.canDelete(c) && (
      <form
        method="post"
        action={`/a/${id}/comments/${c.id}/delete`}
        data-confirm={reply ? t.deleteReply : t.deleteThread}
      >
        <CsrfField token={csrf} />
        <button type="submit" class="quiet">
          {t.delete}
        </button>
      </form>
    );
  const thread = (x: Thread) => (
    <article class={`thread${x.first.resolved_at ? " settled" : ""}`} id={`c-${x.first.id}`}>
      {x.first.quote && (
        <blockquote data-focus={x.first.id} title={t.showPassage}>
          {x.first.quote}
        </blockquote>
      )}
      {one(x.first, false)}
      {x.replies.map((r) => (
        <>
          {one(r, true)}
          {remove(r, true)}
        </>
      ))}
      <div class="c-actions">
        {props.canWrite && (
          <details>
            <summary>{t.reply}</summary>
            <form method="post" action={`/a/${id}/comments`}>
              <CsrfField token={csrf} />
              <input type="hidden" name="reply_to" value={x.first.id} />
              <input type="hidden" name="mentions" value="" />
              <textarea name="body" required maxlength={4000} aria-label={t.reply} />
              <button type="submit">{t.sendReply}</button>
            </form>
          </details>
        )}
        {props.canSettle(x) && (
          <form method="post" action={`/a/${id}/comments/${x.first.id}/resolve`} class="inline">
            <CsrfField token={csrf} />
            <input type="hidden" name="resolved" value={x.first.resolved_at ? "0" : "1"} />
            <button type="submit">{x.first.resolved_at ? t.reopen : t.resolve}</button>
          </form>
        )}
        {remove(x.first, false)}
      </div>
    </article>
  );
  return (
    <aside id="comments" class="comments" aria-label={t.heading}>
      <h2>{t.heading}</h2>
      {props.canWrite && <p class="hint">{t.hint}</p>}
      {props.canWrite && (
        <form method="post" action={`/a/${id}/comments`} class="c-new">
          <CsrfField token={csrf} />
          <input type="hidden" name="quote" id="c-quote" value="" />
          <input type="hidden" name="mentions" value="" />
          <blockquote id="c-quote-show" hidden />
          <textarea
            name="body"
            id="c-body"
            required
            maxlength={4000}
            placeholder={t.placeholder}
            aria-label={t.newComment}
          />
          <button type="submit" class="primary">
            {t.submit}
          </button>
        </form>
      )}
      {open.length === 0 && settled.length === 0 && <p class="muted">{t.none}</p>}
      {open.map(thread)}
      {settled.length > 0 && (
        <details class="settled-list">
          <summary>{t.resolved(settled.length)}</summary>
          {settled.map(thread)}
        </details>
      )}
    </aside>
  );
}

/** The issues a page belongs to, the pages that link to it and the pages it links to (only those the viewer may see). */
export function LinksSection(props: {
  from: LinkedPage[];
  to: LinkedPage[];
  issues: { key: string; title: string; state: IssueState }[];
}) {
  const t = VIEWER;
  const list = (rows: LinkedPage[]) =>
    rows.map((r) => (
      <a href={`/a/${r.id}`} class="item" style="padding:var(--space-1) 0">
        {r.title}
        {r.project && <span class="muted small">{r.project}</span>}
      </a>
    ));
  return (
    <>
      {props.issues.length > 0 && (
        <>
          <h3>{t.issues}</h3>
          {props.issues.map((i) => (
            <a href={`/issues/${i.key}`} class="item" style="padding:var(--space-1) 0">
              {i.key} {i.title}
              <span class="muted small">{STATE_NAMES[i.state]}</span>
            </a>
          ))}
        </>
      )}
      {props.from.length > 0 && (
        <>
          <h3>{t.linkedFrom}</h3>
          {list(props.from)}
        </>
      )}
      {props.to.length > 0 && (
        <>
          <h3>{t.linksTo}</h3>
          {list(props.to)}
        </>
      )}
    </>
  );
}

/** Who may see and change a page, beyond what its project allows. */
export function AccessSection(props: {
  id: string;
  csrf: string;
  restrictions: PathRestriction[];
  rows: { user_id: string; name: string; can: string }[];
  people: { id: string; name: string }[];
  me: string;
  /** Whether it shares its files with other pages. */
  inSet: boolean;
}) {
  const { id, csrf, rows } = props;
  const t = PANELS;
  const own = props.restrictions.find((r) => r.own)?.restriction ?? null;
  const above = props.restrictions.filter((r) => !r.own);
  const modes = [
    { value: "", label: t.modeOpen, note: t.modeOpenNote },
    { value: "edit", label: t.modeEdit, note: t.modeEditNote },
    { value: "view", label: t.modeView, note: t.modeViewNote },
  ];
  const candidates = props.people.filter((p) => !rows.some((r) => r.user_id === p.id));
  return (
    <>
      <form method="post" action={`/a/${id}/access`} class="modes">
        <CsrfField token={csrf} />
        {modes.map((m) => (
          <label class="mode">
            <input type="radio" name="restriction" value={m.value} checked={(own ?? "") === m.value} />
            <span>
              <strong>{m.label}</strong>
              <br />
              <span class="muted small">{m.note}</span>
            </span>
          </label>
        ))}
        <div>
          <button type="submit" class="primary">
            {t.save}
          </button>
        </div>
      </form>
      {props.inSet && <p class="muted small">{t.accessSet}</p>}
      {own && (
        <>
          <h3>{t.people}</h3>
          <ul class="people">
            {rows.map((r) => (
              <li>
                <span>{r.name}</span>
                <span class="muted small">{r.can === "edit" ? t.canEdit : t.canView}</span>
                {r.user_id !== props.me && (
                  <form method="post" action={`/a/${id}/access/remove`}>
                    <CsrfField token={csrf} />
                    <input type="hidden" name="user" value={r.user_id} />
                    <button type="submit" title={t.takeOff(r.name)} aria-label={t.takeOff(r.name)}>
                      ×
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {candidates.length > 0 && (
            <form method="post" action={`/a/${id}/access/people`} class="row">
              <CsrfField token={csrf} />
              <select name="user" aria-label={t.person}>
                {candidates.map((p) => (
                  <option value={p.id}>{p.name}</option>
                ))}
              </select>
              <select name="can" aria-label={t.whatTheyMay}>
                {own === "view" && <option value="view">{t.canView}</option>}
                <option value="edit">{t.canEdit}</option>
              </select>
              <button type="submit">{t.add}</button>
            </form>
          )}
          <p class="muted small">{t.ownerAlways}</p>
        </>
      )}
      {above.length > 0 && (
        <p class="muted small">
          {t.above}{" "}
          {above.map((r, k) => (
            <>
              {k > 0 && ", "}
              <a href={`/a/${r.id}`} style="color:var(--accent)">
                {r.title}
              </a>{" "}
              ({r.restriction === "view" ? t.aboveView : t.aboveEdit})
            </>
          ))}
        </p>
      )}
    </>
  );
}

/** A page's labels, to add and remove; the labels used elsewhere are one click away. */
export function LabelSection(props: { id: string; labels: string[]; choices: string[]; csrf: string }) {
  const { id, labels, csrf } = props;
  const t = PANELS;
  return (
    <>
      {labels.length > 0 ? (
        <ul class="chips-edit">
          {labels.map((l) => (
            <li>
              <a class="chip" href={`/?label=${encodeURIComponent(l)}`}>
                {l}
              </a>
              <form method="post" action={`/a/${id}/labels/remove`}>
                <CsrfField token={csrf} />
                <input type="hidden" name="label" value={l} />
                <button type="submit" title={t.remove(l)} aria-label={t.remove(l)}>
                  ×
                </button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p class="small">{t.labelsNone}</p>
      )}
      <form method="post" action={`/a/${id}/labels`} class="link">
        <CsrfField token={csrf} />
        <input
          name="add"
          type="text"
          required
          maxlength={200}
          placeholder={t.labelsPlaceholder}
          aria-label={t.labelsAdd}
          list="label-choices"
        />
        <datalist id="label-choices">
          {props.choices.map((l) => (
            <option value={l} />
          ))}
        </datalist>
        <button type="submit" class="primary">
          {t.add}
        </button>
      </form>
      {props.choices.length > 0 && (
        <div class="suggest">
          {t.labelsUsed}
          {props.choices.slice(0, 12).map((l) => (
            <form method="post" action={`/a/${id}/labels`}>
              <CsrfField token={csrf} />
              <input type="hidden" name="add" value={l} />
              <button type="submit">+ {l}</button>
            </form>
          ))}
        </div>
      )}
    </>
  );
}

/** `projects`: the owner's choice of projects; an editor (without it) only moves pages within the project. */
export function MoveSection(props: {
  id: string;
  project: string | null;
  projects?: string[];
  csrf: string;
  tree: TreeRow[];
  parent: string | null;
}) {
  const { id, project, projects, csrf, tree } = props;
  const t = PANELS;
  const siblings = siblingsOf(tree, id);
  const place = siblings.findIndex((r) => r.id === id);
  return (
    <>
      {project && (
        <>
          <h3>{t.placeIn(project)}</h3>
          <form method="post" action={`/a/${id}/parent`} class="row">
            <CsrfField token={csrf} />
            <select name="parent" aria-label={t.parent}>
              <option value="" selected={!props.parent}>
                {t.top(project)}
              </option>
              {parentChoices(tree, id).map((o) => (
                <option value={o.id} selected={o.id === props.parent}>
                  {o.label}
                </option>
              ))}
            </select>
            <button type="submit" class="primary">
              {t.putUnder}
            </button>
          </form>
          {siblings.length > 1 && (
            <div class="actions">
              {(["up", "down"] as const).map((dir) => (
                <form method="post" action={`/a/${id}/order`}>
                  <CsrfField token={csrf} />
                  <input type="hidden" name="dir" value={dir} />
                  <button type="submit" disabled={dir === "up" ? place <= 0 : place >= siblings.length - 1}>
                    {dir === "up" ? t.earlier : t.later}
                  </button>
                </form>
              ))}
            </div>
          )}
        </>
      )}
      {projects && (
        <>
          {project && <h3>{t.project}</h3>}
          <p class="small">{project ? t.inProject(project) : t.noProjectYet}</p>
          <form method="post" action={`/a/${id}/project`} class="row">
            <CsrfField token={csrf} />
            <input
              name="project"
              type="text"
              list="project-names"
              required
              maxlength={60}
              placeholder={t.project}
              aria-label={t.project}
            />
            <datalist id="project-names">
              {projects
                .filter((p) => p !== project)
                .map((p) => (
                  <option value={p} />
                ))}
            </datalist>
            <button type="submit">{t.moveTo}</button>
          </form>
          {project && (
            <form method="post" action={`/a/${id}/project`}>
              <CsrfField token={csrf} />
              <input type="hidden" name="project" value="" />
              <button type="submit">{t.removeFrom(project)}</button>
            </form>
          )}
        </>
      )}
    </>
  );
}
