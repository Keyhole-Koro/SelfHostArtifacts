-- What somebody was told of, the latest first, whether they have read it or not.
create index notifications_by_time on notifications (user_id, created_at desc);
