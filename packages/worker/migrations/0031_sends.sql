-- A form that makes something (a comment, an issue, a page) carries a key that the browser has made for this send. When
-- the answer is lost on the way and the form is sent again, the key is here already: nothing is made a second time, and
-- the browser is led to where the first one led. A row is written when the send comes and once more with its answer;
-- the daily cleanup drops it after a day. Whose key it is stands beside it: nobody is led to what another one has made.
create table sends (
  id text not null,
  user_id text not null,
  answer text,                   -- the address that the first one led to; null while that is on its way
  created_at text not null,
  primary key (id, user_id)
);
