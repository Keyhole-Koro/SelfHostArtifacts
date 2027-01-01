-- When something of a project's issues changed that none of them tells by its own time: a milestone, or what an import brought,
-- which keeps the times that it had. Whoever shows issues looks for it to know when to read them again (issues/lists.ts).
alter table issue_trackers add column changed_at text;
