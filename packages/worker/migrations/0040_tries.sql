-- What only a person can tell of what was made: an agent names it, and whoever receives the issue tries it (issues/tries.ts).
-- It stays until they have said how it was, also once the issue is done.
create table issue_tries (
  id text primary key,
  issue_id text not null,
  place integer not null,        -- in which order they are tried
  title text not null,           -- what to do: "Open the tide table on the phone"
  expect text not null,          -- what it is like when all is well
  device text,                   -- on what, as written ("iPhone"); null: on any
  url text,                      -- where it begins
  created_at text not null,
  result text,                   -- good | bad; null: nobody has tried it
  tried_at text,
  tried_by text references users (id) on delete set null,
  comment_id text,               -- what was not right: issue_comments.id
  was text                       -- how the issue stood until it went back with that, as JSON; null: it did not
);
create index issue_tries_issue on issue_tries (issue_id, place);
-- What is left to try is counted on every screen of a project.
create index issue_tries_open on issue_tries (issue_id) where result is null;

-- Of a report (reports = 1): who else has looked at what was made, and what came of it. Null: it does not say.
alter table issue_comments add column checked text;
