-- When the owner reviewed an issue: from then on an agent may take it up by itself, without being told to. That holds for one
-- time and for what they have read: it goes when the issue leaves "todo", and when anybody else rewrites its text
-- (issues/reviewed.ts).
alter table issues add column reviewed_at text;
create index issues_reviewed on issues (reviewed_at) where reviewed_at is not null;

-- A computer whose program takes such issues up by itself: those of which projects, as JSON, and when it said so last.
alter table devices add column takes text;
alter table devices add column takes_at text;

-- The issue that it was given last (its id), and what it had called that question: when the answer is lost on the way, it
-- asks again under the same name and is given the same issue.
alter table devices add column took text;
alter table devices add column took_for text;
