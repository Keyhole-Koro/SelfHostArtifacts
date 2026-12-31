-- What is asked about an issue goes to whoever receives it (issues/whose.ts). 1: only the owner can decide it.
alter table issue_comments add column for_owner integer not null default 0;

-- What waits to be received is counted on every screen, in all projects.
create index issues_to_receive on issues (receiver, project)
  where state = 'in_review' and accepted_at is null and deleted_at is null;
