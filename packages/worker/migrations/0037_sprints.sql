-- What a project does next and what it does now (sprints/sprints.ts). One at most is planned (not started), and one runs.
create table sprints (
  id text primary key,
  project text not null,
  n integer not null,               -- the first of the project is 1
  goal text not null default '',    -- what is other once it is done, in the owner's words
  ideas text not null default '[]', -- JSON: goals that agents propose
  created_at text not null,
  started_at text,                  -- when the owner started it; null: it is planned
  ended_at text,                    -- when the next one started
  unique (project, n)
);
create unique index sprints_planned on sprints (project) where started_at is null;
create unique index sprints_running on sprints (project) where started_at is not null and ended_at is null;

alter table issues add column sprint text;       -- sprints.id: the one in which it is done
alter table issues add column place integer;     -- where in it: the smallest first
alter table issues add column sprint_why text;   -- why now, in a few words of whoever put it there
alter table issues add column doer text references users (id) on delete set null; -- who does it; null: an agent
alter table issues add column candidate_at text; -- since when it is put by for the next sprint
create index issues_sprint on issues (sprint, place) where sprint is not null;
create index issues_candidates on issues (project, candidate_at) where candidate_at is not null;
