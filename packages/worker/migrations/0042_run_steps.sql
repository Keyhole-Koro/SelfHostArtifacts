-- A run can say how far it is with what an earlier one has found: it goes on by itself, it is the owner's turn, or it
-- cannot go on (issues/runs.ts). An alarm shows the last that was said (alarms/band.ts).
alter table issue_run_rules add column step_name text; -- how such a run is called: "alert-step {is} {id} {pull} | {title}"
alter table issue_runs add column step text;           -- what the last of them said of this one
alter table issue_runs add column step_n integer;      -- the number of that run: GitHub may tell of an earlier one later
alter table issue_runs add column pull text;           -- the address of the pull request that it is about
alter table issue_runs add column asks text;           -- the comment in which it asks the owner
create index issue_runs_issue on issue_runs (issue_id);
