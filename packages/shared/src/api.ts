/** What the API for agents (`/api/v1/*`) answers about pages, and what it is sent to move, label or comment one. */

import type { Noted } from "./front-views.ts";
import type { Source } from "./manifest.ts";

export interface ApiError {
  error: { code: string; message: string };
}

export interface BlobCheckResponse {
  missing: string[];
}

export interface PublishResponse extends Noted {
  id: string;
  url: string;
  version: number;
  /** The project the page is in now, as its name is spelled there; missing from a site before 0.10.1. */
  project?: string | null;
}

export interface ConflictError extends ApiError {
  error: { code: "version_conflict"; message: string };
  current_version: number;
}

export interface PageSummary {
  id: string;
  url: string;
  title: string;
  description: string | null;
  /** The project it belongs to, or null. */
  project: string | null;
  /** The page above it in its project's tree, or null at the top. */
  parent: string | null;
  /** Its place among the pages with the same parent, from 1. */
  position: number;
  labels: string[];
  /** Who may see and change it, beyond its project's rules: only some may edit, or only some may view. */
  restriction: "edit" | "view" | null;
  version: number;
  updated_at: string;
  allow_connect: string[];
}

export interface ListResponse {
  artifacts: PageSummary[];
}

export interface ProjectCount {
  /** null for pages without a project. */
  project: string | null;
  count: number;
}

export interface ProjectListResponse {
  projects: ProjectCount[];
}

export interface VersionFile {
  sha256: string;
  size: number;
  type: string;
}

export interface VersionSummary {
  version: number;
  entry: string;
  files: Record<string, VersionFile>;
  created_by: string;
  created_at: string;
  /** What the build said the version was made from, as the page's bar shows it; null: nothing. An older site leaves it out. */
  source?: Source | null;
  /** A workflow on GitHub has sent it, and nobody has looked at it before. */
  by_run?: true;
}

export interface LinkSummary {
  id: string;
  url: string;
  title: string;
}

export interface PageDetail extends PageSummary {
  /** Published in a set, so that its versions have the files of the set's other pages too. An older site leaves it out. */
  in_set?: boolean;
  versions: VersionSummary[];
  /** Pages whose current version links to this one. */
  linked_from: LinkSummary[];
  /** Pages this one's current version links to. */
  links_to: LinkSummary[];
}

export interface SearchResult {
  id: string;
  url: string;
  title: string;
  project: string | null;
  updated_at: string;
  /** Text around the match; the matched words are between [[ and ]]. For a match by meaning, the passage that matched. */
  snippet: string;
  /** words: it has the words; meaning: it says something close in other words; both. */
  match: "words" | "meaning" | "both";
}

export interface SearchResponse {
  results: SearchResult[];
}

/** PATCH /api/v1/artifacts/:id: move a page without making a version. */
export interface MoveRequest {
  /** Another project (null: none). The pages under it move along, and it goes to the top. */
  project?: string | null;
  /** The page to go under, in the same project (null: the top). */
  parent?: string | null;
  /** Its place among its siblings, from 1. */
  position?: number;
}

export interface MoveResponse {
  id: string;
  project: string | null;
  parent: string | null;
  position: number;
  /** Its own, with what it has kept of the pages that it was under. Older sites do not say. */
  restriction?: PageSummary["restriction"];
}

export interface CommentSummary {
  id: string;
  /** The thread's first comment, for a reply; null for a thread's first comment. */
  reply_to: string | null;
  author: string;
  /** Written by an agent (a device), not a person. */
  by_agent: boolean;
  /** Written by the owner of the site. Older sites do not say. */
  by_owner?: boolean;
  body: string;
  /** The passage of the page it is about; null for the whole page. */
  quote: string | null;
  /** The version it was written on. */
  version: number;
  /** For a thread's first comment: whether the thread is settled. */
  resolved: boolean;
  created_at: string;
}

export interface CommentListResponse {
  comments: CommentSummary[];
}

/** POST /api/v1/artifacts/:id/comments */
export interface CommentRequest {
  body: string;
  /** Reply in this thread (the id of its first comment). */
  reply_to?: string;
  /** A passage of the page, for a new thread about it. */
  quote?: string;
  /** With reply_to: settle the thread after replying. */
  resolve?: boolean;
}

export interface ActivityItem {
  at: string;
  kind: "created" | "updated" | "commented" | "replied" | "resolved";
  /** Who did it; by_agent when it was an agent's device. */
  actor: string;
  by_agent: boolean;
  /** The owner of the site did it. Older sites do not say. */
  by_owner?: boolean;
  /** For an agent's doing: the person whose agent it is. */
  agent_of?: string | null;
  page: { id: string; url: string; title: string; project: string | null };
  version: number | null;
  /** The comment it is about (for a reply, its thread). */
  comment_id: string | null;
}

export interface ActivityResponse {
  activity: ActivityItem[];
}

/** One page of the owner's design instructions. */
export interface DesignText {
  id: string;
  url: string;
  title: string;
  /** The project whose pages it is for; null: every page. */
  project: string | null;
  version: number;
  updated_at: string;
  /** Its Markdown, or the start of it if `cut`. */
  text: string;
  cut?: true;
}

/** GET /api/v1/design?project=: the owner's own instructions for a page of that project, those for every page first. */
export interface DesignResponse {
  pages: DesignText[];
  /** Pages with the label that do not count: not in Markdown (format), or saved last by someone else (author). */
  left_out: { url: string; why: "format" | "author" }[];
  /** The kinds of diagram that this site has besides those of every site. An older one leaves them out. */
  diagrams?: {
    kinds: DiagramKind[];
    /** Pages with that label that do not count, some of them for want of a script (diagram-kinds.ts). */
    left_out: { url: string; why: "format" | "author" | "script" }[];
  };
}

/** A block of code in the language `name` is shown as such a diagram. The page says how one is written. */
export interface DiagramKind {
  name: string;
  url: string;
  title: string;
  description: string | null;
}

/** Changes a page's labels: `set` replaces them all; otherwise `add` and `remove`. */
export interface LabelRequest {
  set?: string[];
  add?: string[];
  remove?: string[];
}

export interface LabelResponse {
  id: string;
  labels: string[];
}

/** One page of a set after POST /api/v1/sets. */
export interface SetPageResult {
  key: string;
  id: string;
  url: string;
  version: number;
  /**
   * created: a new page; updated: a new version; unchanged: what it had already, so no version; restored: it was in
   * the trash and the build has it again, so it is back at its URL (with a new version if it changed).
   */
  status: "created" | "updated" | "unchanged" | "restored";
  /**
   * What the page's bar says now: its current version's source, read back after the publish (null: nothing), so
   * the publisher can check that every page says the build it just sent. An older site leaves it out.
   */
  source?: Source | null;
}

export interface SetPublishResponse extends Noted {
  set: string;
  /** The project the set's pages are in. */
  project: string | null;
  pages: SetPageResult[];
  /** Pages of the set that this build no longer has. They stay; `codesk publish --prune` moves them to the trash. */
  left: { key: string; id: string; url: string }[];
}
