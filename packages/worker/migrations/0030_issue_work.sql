-- Where an issue is worked on just now: a conversation with an agent, as the program that shows such conversations on a
-- computer tells it (Agent Deck). Only what a list needs: its name and how it stands, nothing of what is said in it.
-- A report writes one row of this table and no index beside it, hence "without rowid": conversations change their state
-- with every turn, and Cloudflare's free plan has 100,000 written rows a day.
create table issue_work (
  issue_id text not null,
  device_id text not null,           -- the computer that told it, which is the one that signed the report
  session text not null,             -- how its program names the conversation
  name text not null default '',
  agent text,
  branch text,
  deck text,                         -- the origin of the Deck that told it: the way into the conversation
  state text not null,               -- asking | waiting | working | idle
  since text not null,               -- first told
  state_at text not null,            -- since when it is in this state
  changed_at text not null,          -- when something that is shown of it changed last
  heard_at text not null,            -- when it was told last; after 7 days of silence it goes with the daily cleanup
  told_at integer not null,          -- the program's own clock (ms) at the newest report that was taken
  primary key (issue_id, device_id, session)
) without rowid;

-- Where one starts work on an issue on this computer: the origin of its Deck.
alter table devices add column deck text;
