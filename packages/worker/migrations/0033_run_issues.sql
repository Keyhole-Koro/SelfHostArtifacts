-- Runs of a workflow on GitHub that make issues, such as the one that looks into an alert: which runs, and what the owner
-- is asked about each. A computer asks for it and the owner says yes; what is asked for anew takes the place of what was
-- there once they do.
create table issue_run_rules (
  id text primary key,
  project text not null,             -- whose issues they are
  source text not null,              -- the repository: my-org/app
  workflow text not null,            -- .github/workflows/alerts.yml
  run_name text not null,            -- how the name of a run is read: "alert-check {env} {id} | {title}"
  labels text not null,              -- JSON: what the issues are labelled
  question text not null,            -- what is asked when a run has ended
  choices text not null,             -- JSON: what the owner can pick from
  created_at text not null,
  device_id text not null,           -- the computer that asked for it
  approved_at text                   -- when the owner said yes; null: not yet, and no run counts by it
);

-- The runs that were taken in, by the id in their names. GitHub may tell of one twice, late, in the wrong order or not at
-- all: whatever comes first writes the row, together with the issue. After 90 days it goes with the daily cleanup.
create table issue_runs (
  project text not null,
  run text not null,                 -- the repository, the workflow, and {env} and {id} of its name
  issue_id text not null,
  at text not null,
  asked_at text,                     -- when the owner was asked about it, or was being asked already; null: not yet
  primary key (project, run)
) without rowid;
