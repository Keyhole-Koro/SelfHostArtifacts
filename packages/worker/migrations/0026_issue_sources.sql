-- An issue that was brought from another tracker is known by where it is from, whatever number or team it has there now.
create index issues_source on issues (source) where source is not null;
