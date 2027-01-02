-- How much a pull request changes: files, and lines that come and go. GitHub tells so with its news (issues/webhook.ts), and
-- where there is no webhook it is known once somebody has looked at the changes (issues/diffs.ts). Null: not known yet.
alter table issue_refs add column files integer;
alter table issue_refs add column additions integer;
alter table issue_refs add column deletions integer;
