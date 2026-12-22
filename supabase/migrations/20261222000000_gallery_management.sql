-- Una sola configuración para todo el portal. NULL conserva la carpeta original
-- hasta que un administrador elija la primera secuencia.
create table members_private.media_settings (
  singleton boolean primary key default true check (singleton),
  selection text[] check (cardinality(selection) between 1 and 10),
  revision integer not null default 0,
  show_group boolean not null default true
);
alter table members_private.media_settings enable row level security;
revoke all on members_private.media_settings from public, anon, authenticated;
insert into members_private.media_settings default values;

alter table members_private.videos
  add column deleted_by uuid references members_private.profiles(user_id) on delete set null;

create function public.portal_media_settings()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('selection', selection, 'revision', revision, 'show_group', show_group)
    from members_private.media_settings where singleton;
$$;

-- La foto provisional está en Pages, fuera de Drive.
create function public.portal_group_visibility(visible boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform members_private.require_admin();
  update members_private.media_settings set show_group = visible where singleton;
  return visible;
end;
$$;

-- Listado administrativo independiente del límite de la galería pública.
-- También permite reintentar la confirmación de una operación ya hecha en Drive.
create function public.portal_media_library(page_offset integer default 0)
returns table (id uuid, title text, mime_type text, has_cover boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform members_private.require_admin();
  return query
    select v.id, v.title, v.mime_type, v.cover is not null
    from members_private.videos v where v.status='approved' and v.deleted_at is null
    order by v.decided_at desc, v.id limit 100 offset page_offset;
end;
$$;

-- Solo member-video puede guardar, después de comprobar las carpetas en Drive.
create function public.portal_save_carousel(actor uuid, expected_revision integer, selection text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  current_revision integer;
  photo text;
begin
  if public.portal_content_service('can_review',jsonb_build_object('actor',actor)) is distinct from 'true'::jsonb then
    raise insufficient_privilege;
  end if;
  select s.revision into current_revision from members_private.media_settings s where singleton for update;
  if current_revision is distinct from expected_revision then return null; end if;
  if selection is null or array_ndims(selection) is distinct from 1 or cardinality(selection) not between 1 and 10
     or (select count(distinct key) from unnest(selection) key) <> cardinality(selection) then
    raise invalid_parameter_value;
  end if;
  foreach photo in array selection loop
    if photo = 'local:grupal-provisional' or photo ~ '^(carousel|about):[a-zA-Z0-9_-]{10,128}$' then continue; end if;
    if not exists (
      select from members_private.videos v where v.id = split_part(photo, ':', 2)::uuid
        and photo = 'gallery:' || v.id::text and v.status='approved'
        and v.deleted_at is null and v.mime_type like 'image/%'
    ) then return null; end if;
  end loop;
  update members_private.media_settings s
    set selection=portal_save_carousel.selection, revision=s.revision+1 where singleton;
  return public.portal_media_settings();
end;
$$;

-- La misma fila serializa el borrado y la edición del carrusel. El archivo
-- ya está en la papelera de Drive cuando se llama a esta función.
create function public.portal_finish_trash(actor uuid, media_id uuid, expected_drive_id text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  key constant text := 'gallery:' || media_id::text;
begin
  if public.portal_content_service('can_review',jsonb_build_object('actor',actor)) is distinct from 'true'::jsonb then
    raise insufficient_privilege;
  end if;
  perform 1 from members_private.media_settings where singleton for update;
  update members_private.videos v set status='abandoned', deleted_at=now(), deleted_by=actor, cover=null
    where v.id=media_id and v.drive_id=expected_drive_id and v.status='approved' and v.deleted_at is null;
  if not found then
    return exists (select from members_private.videos v where v.id=media_id and v.drive_id=expected_drive_id
      and v.status='abandoned' and v.deleted_at is not null and v.decision='approved');
  end if;
  update members_private.media_settings
    set selection=case when cardinality(selection)=1 then array['local:grupal-provisional']
                       else array_remove(selection,key) end,
        revision=revision+1
    where singleton and key=any(selection);
  return true;
end;
$$;

-- Una foto seleccionada sigue disponible aunque salgan más de 100 nuevas.
-- Drive siempre debe confirmar que continúa en la carpeta de aprobadas.
create or replace function public.portal_photo_gallery(drive_ids text[])
returns table (id uuid) language sql stable security definer set search_path = '' as $$
  with photos as (
    select v.id, row_number() over (order by v.decided_at desc, v.id) as position
      from members_private.videos v
      where v.status='approved' and v.mime_type<>'video/mp4' and v.drive_id=any(drive_ids)
  )
  select p.id from photos p cross join members_private.media_settings s
    where p.position <= 100 or ('gallery:' || p.id::text)=any(s.selection)
    order by p.position;
$$;

revoke all on function public.portal_media_settings(), public.portal_group_visibility(boolean),
  public.portal_media_library(integer), public.portal_save_carousel(uuid,integer,text[]),
  public.portal_finish_trash(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.portal_media_settings() to anon, authenticated, service_role;
grant execute on function public.portal_group_visibility(boolean), public.portal_media_library(integer) to authenticated;
grant execute on function public.portal_save_carousel(uuid,integer,text[]),
  public.portal_finish_trash(uuid,uuid,text) to service_role;
notify pgrst, 'reload schema';
