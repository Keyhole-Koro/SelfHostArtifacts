-- Issues: what is to be done in a project, and where each thing stands. Agents and people write them;
-- pull requests move them (GitHub tells the site through a webhook).
create table issue_trackers (      -- the projects that keep issues
  project text primary key,        -- the project's name, as in artifacts.project
  key text not null unique,        -- "MED": its issues are MED-1, MED-2, …
  next integer not null default 1, -- the number of the next issue
  created_at text not null
);

create table issues (
  id text primary key,
  project text not null,
  number integer not null,             -- the 12 of MED-12
  title text not null,
  body text not null default '',       -- Markdown
  state text not null,                 -- backlog | todo | in_progress | in_review | done | canceled
  priority integer not null default 0, -- 1 urgent, 2 high, 3 medium, 4 low; 0 none
  decision_at text,                    -- since when it waits for the owner to decide something; null: it does not
  parent text,                         -- the issue it is a part of
  milestone text,                      -- issue_milestones.id
  branch text,                         -- the branch the work on it is on
  boxes integer not null default 0,    -- task boxes in the body, and how many are ticked
  boxes_done integer not null default 0,
  author_user text,                    -- who wrote it: a person (users.id), or
  author_device text,                  -- an agent (devices.id)
  author_name text not null,
  created_at text not null,
  updated_at text not null,
  started_at text,                     -- when it first went to in_progress
  closed_at text,                      -- when it became done or canceled
  deleted_at text,                     -- in the trash since; purged after TRASH_DAYS
  source text,                         -- where it was brought from: "linear:<id>"
  unique (project, number)
);
create index issues_state on issues (project, state, updated_at desc);
create index issues_updated on issues (updated_at);
create index issues_parent on issues (parent) where parent is not null;
create index issues_decision on issues (decision_at) where decision_at is not null;

create table issue_labels (
  issue_id text not null,
  label text not null,                 -- as written ("Bug", "監視・運用"); one spelling per project
  primary key (issue_id, label)
);
create index issue_labels_label on issue_labels (label);

create table issue_links (             -- between two issues
  from_id text not null,
  to_id text not null,
  kind text not null,                  -- blocks | related | duplicate (from is a duplicate of to)
  primary key (from_id, to_id, kind)
);
create index issue_links_to on issue_links (to_id);

create table issue_refs (              -- what else belongs to an issue: pull requests, commits, pages, other addresses
  issue_id text not null,
  url text not null,
  kind text not null,                  -- pull | commit | page | link
  title text,
  state text,                          -- of a pull request: draft | open | merged | closed
  closes integer not null default 0,   -- 1: merging the pull request ends the issue
  named integer not null default 0,    -- 1: linked because the pull request (or commit) names the issue
  page_id text,                        -- of a page on this site: artifacts.id
  created_at text not null,
  updated_at text not null,
  primary key (issue_id, url)
);
create index issue_refs_url on issue_refs (url);
create index issue_refs_page on issue_refs (page_id) where page_id is not null;

create table issue_comments (
  id text primary key,
  issue_id text not null,
  reply_to text,                       -- the comment it answers, or null
  author_user text,
  author_device text,
  author_name text not null,
  body text not null,                  -- Markdown
  asks integer not null default 0,     -- 1: it asks the owner to decide something
  choices text,                        -- JSON: what the owner can pick from, for a question
  answers integer not null default 0,  -- 1: the owner decided with it
  created_at text not null,
  edited_at text,
  source text
);
create index issue_comments_issue on issue_comments (issue_id, created_at);
create unique index issue_comments_source on issue_comments (source) where source is not null;

create table issue_events (            -- what changed on an issue, for its history
  id text primary key,
  issue_id text not null,
  at text not null,
  actor_user text,
  actor_device text,
  actor_name text not null,
  kind text not null,                  -- created | state | title | body | priority | labels | parent | milestone | branch | link | unlink | pull | commit
  detail text                          -- JSON, by kind: {"from":"todo","to":"done"}, …
);
create index issue_events_issue on issue_events (issue_id, at);

create table issue_milestones (        -- a goal that several issues of a project lead to
  id text primary key,
  project text not null,
  name text not null,
  body text not null default '',
  due text,                            -- a day (2027-01-31), or null
  closed_at text,
  created_at text not null,
  source text,
  unique (project, name)
);

create table issue_files (             -- pictures in issues and comments: /issues/files/<sha256>.<ext>, kept with the pages' files
  sha256 text not null,
  project text not null,
  type text not null,
  size integer not null,
  name text not null,
  created_at text not null,
  primary key (sha256, project)
);

create table issue_hooks (             -- where GitHub sends what happens to pull requests: /hooks/github/<id>
  id text primary key,                 -- the secret is derived from it (SESSION_SECRET), so it is not kept here
  label text not null,                 -- the repository or organization, as the owner names it
  created_at text not null,
  last_at text,                        -- the last delivery, and what came of it
  last_result text
);

-- What issues say, searchable as pages are (0009_search.sql): any part of a word, Japanese included.
create virtual table issue_text using fts5(id unindexed, title, body, comments, tokenize = 'trigram');
