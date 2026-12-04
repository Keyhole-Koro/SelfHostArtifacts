-- Pages published together from one build (a map and a film of each of its flows, say). Each is a page of
-- its own: in the tree, the list and search, with its own URL, versions and comments. The build names the
-- set and each page, so publishing it again updates the same pages, and a link from one page's file to
-- another page's file opens that page.
create table page_sets (
  id text primary key,
  project text,             -- the project its pages are in; null for pages without one
  key text not null,        -- the build's name for the set (artifact-set.json's "set"), one per project
  title text,
  created_at text not null,
  updated_at text not null
);
create unique index page_sets_key on page_sets (coalesce(project, ''), key);

alter table artifacts add column set_id text;   -- the set the page was published in, or null
alter table artifacts add column set_key text;  -- its name in that set
create unique index artifacts_set_key on artifacts (set_id, set_key) where set_id is not null;

alter table versions add column source text;    -- JSON {repo, commit, generator, dirty}: what the build says it was made from
