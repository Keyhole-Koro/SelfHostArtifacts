-- A page of a set that somebody saved in the browser had the text of all the set's pages, of those too that are closed to
-- its readers. Here that goes from the search and from the comparing of versions. The page's own text comes back with its
-- next build, or with `rolltop reindex`; the daily cleanup makes its vectors anew.
update page_text set body = '' where id in (
  select a.id from artifacts a join versions v on v.artifact_id = a.id and v.version = a.current_version
  where a.set_id is not null and v.created_by like 'web-%' and v.entry not like '%.md');
delete from page_chunks where artifact_id in (
  select a.id from artifacts a join versions v on v.artifact_id = a.id and v.version = a.current_version
  where a.set_id is not null and v.created_by like 'web-%' and v.entry not like '%.md');
update page_vectors set version = 0 where artifact_id in (
  select a.id from artifacts a join versions v on v.artifact_id = a.id and v.version = a.current_version
  where a.set_id is not null and v.created_by like 'web-%' and v.entry not like '%.md');
update versions set text = null where created_by like 'web-%' and entry not like '%.md'
  and artifact_id in (select id from artifacts where set_id is not null);
