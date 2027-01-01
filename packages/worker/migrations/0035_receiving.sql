-- An issue in review waits for one person who looks at what was made and receives it, or gives it back (issues/receiving.ts).
-- Who that is; null: the owner.
alter table issues add column receiver text references users (id) on delete set null;
-- When it was received, and by whom. While a pull request of it is not merged yet, it stays in review until that is.
alter table issues add column accepted_at text;
alter table issues add column accepted_by text references users (id) on delete set null;

-- 1: with this comment an agent hands over what it has made: what is other now, how it was checked, what is left.
alter table issue_comments add column reports integer not null default 0;

-- The newest commit of a pull request, as GitHub told of it. What is pushed to it after somebody received it, they have not seen.
alter table issue_refs add column head text;
