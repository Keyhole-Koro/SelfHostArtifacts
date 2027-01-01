-- A site can move to another host. A passkey is made for one host and goes on working for that one alone, so the site
-- notes which: when it is made, and at each sign-in, from what the device has signed.
alter table passkeys add column rp_id text;     -- the host, without a port; null: made before this was noted
-- For which host its owner was told that a passkey is good to have. That is said once for each.
alter table passkeys add column told_for text;
