-- The browsers of the owner that ring when something cannot wait (alarms/bells.ts), and what each alarm has rung for.
create table bells (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  session_id text not null,            -- the session that asked for it, which takes it along when it is signed out
  endpoint text not null unique,       -- where its push service takes messages for it
  p256dh text not null,                -- only this browser reads what is encrypted for this key
  auth text not null,
  label text not null,                 -- "iPhone / iPad · Safari"
  lang text not null,
  ahead integer not null,              -- how many minutes its clock is ahead of UTC
  created_at text not null
);
create index bells_user on bells (user_id);

-- By which key push services know this site. Made with the first bell; each of them holds only for that key.
create table bell_key (
  one integer primary key check (one = 1),
  public_key text not null,
  private_key text not null            -- sealed (core/sealed.ts)
);

alter table alarms add column told text;                       -- it has rung for all that was until then
alter table alarms add column rang_at text;                    -- when it rang the last time
alter table alarms add column times integer not null default 0; -- how often for the same
alter table alarms add column seen_at text;                    -- when the owner has looked at it since
alter table alarms add column quiet_until text;                -- the owner wants to hear nothing of it before
