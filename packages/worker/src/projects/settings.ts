import { type Context, Hono } from "hono";
import { fromForm, onlyOwner } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { Refusal } from "../core/refusal.ts";
import { formFields } from "../core/request.ts";
import { githubSection, issueSettings, issuesSection } from "../issues/screens/settings.ts";
import { ISSUE_SETTINGS_REFUSED, ISSUE_SETTINGS_WORDS } from "../issues/screens/settings-words.ts";
import { designPages } from "../pages/design.ts";
import type { OwnersPage } from "../pages/owners.ts";
import { designPagesOf, writeDesign } from "../pages/screens/design.ts";
import { backTo, settings } from "../settings/frame.ts";
import { card, item, items, longText, radios, select } from "../ui/forms.ts";
import { settingsAddress } from "../ui/frame.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { form, more, saysDone, title } from "../ui/parts.ts";
import { inTheirWords } from "../ui/refused.ts";
import type { Screen } from "../ui/screen.ts";
import { changeProject, type ProjectSettings, projectSettings, removeMember, setMember } from "./projects.ts";
import type { MemberRow, ProjectAccess } from "./store.ts";
import { PROJECT_REFUSED, PROJECT_WORDS } from "./words.ts";

/** A project's settings, for the owner, at /projects/<name>. What is set about its issues is in the folder of those. */
export const projectPages = new Hono<AppEnv>();
projectPages.onError(
  inTheirWords({ en: ISSUE_SETTINGS_REFUSED.en, ja: { ...ISSUE_SETTINGS_REFUSED.ja, ...PROJECT_REFUSED.ja } }),
);

// The name in the address is decoded already. Decoding it again would fail on "50% off", and take "a%20b" for "a b".
const projectIn = (c: Context<AppEnv>): string => c.req.param("name")!;

projectPages.get("/:name", onlyOwner, async (c) => {
  const { work } = c.var;
  const project = await projectSettings(work, projectIn(c));
  const { name } = project;
  return settings(c, { project: name }, async (screen) => {
    const [design, issues, github] = await Promise.all([
      designPages(c.env.DB, { project: name }),
      issuesSection(work, screen, name),
      githubSection(work, screen, name),
    ]);
    const { lang } = screen;
    const t = PROJECT_WORDS[lang];
    return {
      lead: html`${t.pages(project.pages)}${more(`/p/${encodeURIComponent(name)}`, t.open)}`,
      body: [
        aboutSection(screen, project),
        accessSection(screen, project),
        membersSection(screen, project),
        issues,
        github,
        designSection(screen, name, design),
      ],
      toast: saysDone(screen, { ...t.did, ...ISSUE_SETTINGS_WORDS[lang].did }),
    };
  });
});

projectPages.route("/", issueSettings);

// --- What it is about, and who sees it ---

function aboutSection(screen: Screen, { name, description }: ProjectSettings): Html {
  const t = PROJECT_WORDS[screen.lang];
  const text = longText({
    name: "description",
    value: description ?? "",
    hint: title(t.aboutRead),
    more: { maxlength: 1000, "aria-label": t.about },
  });
  return html`<section><h3>${t.about}</h3>${form(screen, settingsAddress(name), {}, html`${text}<button class="btn">${t.save}</button>`)}</section>`;
}

function accessSection(screen: Screen, { name, access }: ProjectSettings): Html {
  const t = PROJECT_WORDS[screen.lang];
  const choices = [
    { value: "everyone", says: t.everyone, means: t.everyoneMeans },
    { value: "members", says: t.members, means: t.membersMeans },
  ];
  const inner = html`${radios("access", access, choices, t.seen)}<button class="btn">${t.save}</button>`;
  return html`<section id="access"><h3>${t.seen}</h3>${form(screen, settingsAddress(name), {}, inner)}</section>`;
}

/** Who can be let in, and what the screen says about that afterwards. */
const LET_IN = { everyone: "open", members: "closed" } as const satisfies Record<ProjectAccess, string>;
const isAccess = (word: string): word is ProjectAccess => Object.hasOwn(LET_IN, word);

projectPages.post("/:name", onlyOwner, fromForm, async (c) => {
  const fields = await formFields(c);
  const [description, access] = [fields.one("description"), fields.one("access")];
  if (access !== undefined && !isAccess(access))
    throw new Refusal(400, "bad_request", `Who sees a project is one of ${Object.keys(LET_IN).join(", ")}.`);
  const name = await changeProject(c.var.work, projectIn(c), {
    ...(description !== undefined && { description: description.trim().slice(0, 1000) || null }),
    ...(access && { access }),
  });
  return backTo(c, settingsAddress(name), access ? LET_IN[access] : "saved");
});

// --- Members ---

function membersSection(screen: Screen, { name, access, members, others }: ProjectSettings): Html {
  const t = PROJECT_WORDS[screen.lang];
  const add = others.length
    ? form(
        screen,
        `${settingsAddress(name)}/members`,
        {},
        html`<div class="inline">${select({
          name: "user",
          label: t.person,
          options: others.map(({ id, name: says }) => ({ value: id, says })),
        })}${select({
          name: "role",
          label: t.role,
          options: (["viewer", "editor"] as const).map((role) => ({ value: role, says: t.roles[role] })),
        })}<button class="btn">${t.add}</button></div>`,
        { again: true },
      )
    : html`<p>${title(members.length ? t.allAreMembers : t.nobodyInvited)}${more("/settings/people", t.invite)}</p>`;
  return html`<section id="members"><h3>${t.memberList}</h3><p>${title(access === "everyone" ? t.openMembers : t.onlyMembers)}</p>${items(
    members.map((member) => memberLine(screen, name, member)),
    t.noMembers,
  )}${add}</section>`;
}

function memberLine(screen: Screen, project: string, { user_id, name, role }: MemberRow): Html {
  const t = PROJECT_WORDS[screen.lang];
  const to = `${settingsAddress(project)}/members`;
  const [other, says] = role === "editor" ? ["viewer", t.makeViewer] : ["editor", t.makeEditor];
  const button = (what: Piece) => html`<button class="btn">${what}</button>`;
  return item({
    sign: icon("person", 18),
    title: name,
    under: [t.roles[role]],
    acts: card(
      { does: t.change, to: name },
      html`${form(screen, to, { user: user_id, role: other }, button(says))}${form(screen, `${to}/remove`, { user: user_id }, button(t.remove))}`,
    ),
  });
}

projectPages.post("/:name/members", onlyOwner, fromForm, async (c) => {
  const fields = await formFields(c);
  const role = fields.one("role") === "editor" ? "editor" : "viewer";
  const { project, person } = await setMember(c.var.work, projectIn(c), fields.one("user") ?? "", role);
  return backTo(c, settingsAddress(project), "member", person);
});

projectPages.post("/:name/members/remove", onlyOwner, fromForm, async (c) => {
  const { project, person } = await removeMember(c.var.work, projectIn(c), (await formFields(c)).one("user") ?? "");
  return backTo(c, settingsAddress(project), "left", person);
});

// --- How its pages look ---

function designSection(screen: Screen, name: string, pages: readonly OwnersPage[]): Html {
  const t = PROJECT_WORDS[screen.lang];
  const has = pages.some(({ project }) => project === name);
  return html`<section id="design"><h3>${t.design}</h3><p>${title(t.designCounts)}</p>${designPagesOf(screen, pages)}${writeDesign(screen, has ? [] : [name])}</section>`;
}
