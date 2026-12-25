-- Which files the bucket keeps, each once under the hash of its bytes: blobs/<sha256>. The bucket tells only of one file at
-- a time, and a request may ask it, the database and the like no more than 1,000 times on Cloudflare's free plan. A set of
-- 100 pages with 500 files needed more than that. The database tells of all of them in one answer.
create table blobs (
  sha256 text primary key,
  size integer not null,
  kept_at text not null                -- since when; one that nothing uses goes with the daily cleanup, a day later
) without rowid;

insert or ignore into blobs (sha256, size, kept_at)
  select f.value ->> 'sha256', f.value ->> 'size', v.created_at from versions v, json_each(v.files) f;
insert or ignore into blobs (sha256, size, kept_at)
  select sha256, size, created_at from issue_files;
