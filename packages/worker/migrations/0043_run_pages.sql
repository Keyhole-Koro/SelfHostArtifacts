-- A workflow can write a page about what a run has found, which stands with the issue of that run (issues/run-pages.ts).
-- GitHub says of each such run which one it is, and it writes that one page and nothing else.
alter table issue_run_rules add column page_name text;     -- what the page is called: "{title}: explained"; null: none is taken
alter table issue_run_rules add column page_workflow text; -- the workflow whose runs write it: .github/workflows/explain.yml
alter table issue_run_rules add column page_hosts text;    -- JSON: the hosts to which its links may lead
alter table issue_runs add column page text;               -- the page that was written about this run
alter table issue_runs add column repo_id text;            -- by which GitHub knows the repository: a name can go to somebody else
alter table issue_runs add column branch text;             -- its default branch
