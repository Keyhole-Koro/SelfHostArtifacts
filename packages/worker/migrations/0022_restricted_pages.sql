-- Whatever somebody invited opens asks which pages are restricted. This finds them without reading every page.
create index artifacts_restricted on artifacts (restriction, deleted_at) where restriction is not null;
