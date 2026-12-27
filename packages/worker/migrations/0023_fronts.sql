-- Fronts: what stands in the frame that the site draws around a project. A front has a shape, which agents and people
-- change in steps; packages/shared/src/front.ts has the form of both.
create table fronts (
  project text primary key,          -- the project's name, as in artifacts.project
  standard text not null,            -- work | read | log: the front it began with, chosen once by counting what there was
  n integer not null default 0,      -- the change in force; 0: none, so the standard front stands
  newest integer not null default 0, -- the last number that a change was given, whatever became of it
  hinted_at text                     -- when an agent was last given a hint about the project (fronts/note.ts)
);

-- Nothing here is ever overwritten but what became of a change, so each can be looked at again, and taken back. Only in
-- ideas the names of milestones are changed, when they are renamed (fronts/milestones.ts).
create table front_changes (
  project text not null,
  n integer not null,                -- 1, 2, … in each project
  state text not null,               -- counts | waits | turned_down | lapsed | withdrawn | looked (somebody judged that nothing is needed)
  base integer not null,             -- the change in force before it; while it waits: when it was made
  steps text not null,               -- JSON: what it does to the front of `base`
  shape text not null,               -- JSON: the front with it
  idea text,                         -- JSON: what it is about, if it waited or nobody asked for it (ideaOf() in fronts/ideas.ts)
  took_off text,                     -- JSON: what it took off the front when it came into force, in the same words. No agent
                                     -- brings that back by itself
  mark text,                         -- of an idea that counted at once: new | kept | unwanted (the owner took it away on
                                     -- the site) | withdrawn (an agent did, whoever wanted that)
  seen integer not null default 0,   -- on how many days the owner opened the front while it was marked as new,
  seen_on text,                      -- and the last one of them
  undoes integer,                    -- the change that it takes back
  began integer,                     -- of a block that somebody moved by hand: the first of the moves that are told as one
  what text not null,                -- what changes, in a sentence for people
  why text,
  asked text,                        -- the words of the person who asked for it, as the agent gave them
  answer text,                       -- what the owner said to it
  counts text not null,              -- JSON: how much there was in the project then
  author_user text,                  -- a person (users.id), or
  author_device text,                -- an agent (devices.id)
  author_name text not null,
  created_at text not null,
  decided_at text,                   -- when it began to count, or was turned down
  primary key (project, n)
);
create index front_changes_waiting on front_changes (state, created_at) where state = 'waits';

create table front_wishes (          -- what the owner wrote on a front, for the next agent that comes by
  id integer primary key autoincrement, -- never twice, as an agent answers by it, however late
  project text not null,
  text text not null,
  created_at text not null,
  done_at text,                      -- when an agent dealt with it,
  change integer                     -- and with which change
);
create index front_wishes_open on front_wishes (project) where done_at is null;

create table visits (                -- the pages that somebody opened, to go on where they stopped. Only they see it.
  user_id text not null,
  artifact_id text not null,
  at text not null,                  -- the last time
  primary key (user_id, artifact_id)
) without rowid;
create index visits_at on visits (at);
