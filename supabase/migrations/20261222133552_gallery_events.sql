-- Catálogo compartido por las fotos y los videos. Un nombre propuesto por un
-- miembro no pertenece al catálogo hasta que se aprueba la publicación.
create table members_private.gallery_events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (
    char_length(name) between 1 and 100
    and name = btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g'))
    and name !~ '[[:cntrl:]]'
  )
);
create unique index gallery_events_name on members_private.gallery_events (lower(name));
alter table members_private.gallery_events enable row level security;
revoke all on members_private.gallery_events from public, anon, authenticated;

insert into members_private.gallery_events (name) values ('OP Smile at Christmas 4');
