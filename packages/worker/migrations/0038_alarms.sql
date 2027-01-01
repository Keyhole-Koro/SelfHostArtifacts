-- What is urgent stands at the top of every screen of the owner until it is over. Only the owner makes an issue so, or a
-- check on GitHub to which they have said yes (alarms/alarms.ts). That an agent calls an issue urgent is no alarm.
create table alarms (
  issue_id text primary key,
  since text not null,                 -- when it was found, or made one
  watched integer not null default 0   -- 1: the check that found it says when it is over, and no agent closes it before
) without rowid;

alter table issue_run_rules add column priority integer not null default 0; -- of its issues; 1: they are alarms
alter table issue_run_rules add column over_name text; -- how a run is called that says that an earlier one is over
alter table issue_runs add column over_at text;        -- when a run said so of this one
