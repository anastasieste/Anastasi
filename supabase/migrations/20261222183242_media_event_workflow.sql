-- La propuesta queda en la fila privada del envío. Solo el nombre elegido por
-- un administrador puede convertirse en un evento del catálogo.
alter table members_private.videos
  add column event_id uuid references members_private.gallery_events(id),
  add column suggested_event text check (char_length(suggested_event) between 1 and 100
    and suggested_event !~ '[[:cntrl:]]' and suggested_event = btrim(regexp_replace(suggested_event, '[[:space:]]+', ' ', 'g'))),
  add constraint one_event_choice check (event_id is null or suggested_event is null);
create index videos_event on members_private.videos (event_id) where event_id is not null;

create function public.portal_gallery_events()
returns table (id uuid, name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform members_private.require_member();
  return query select e.id, e.name from members_private.gallery_events e order by lower(e.name), e.id;
end;
$$;

-- La edición conserva el id y, con él, todas las asociaciones. Rechazar una
-- versión antigua evita que dos administradores sobrescriban sus cambios.
create function public.portal_save_event(event_id uuid, event_name text, previous_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cleaned text := btrim(regexp_replace(event_name, '[[:space:]]+', ' ', 'g'));
  saved members_private.gallery_events;
begin
  perform members_private.require_admin();
  if event_id is null then
    insert into members_private.gallery_events(name) values (cleaned) returning * into saved;
  else
    update members_private.gallery_events e set name=cleaned
      where e.id=event_id and e.name=previous_name returning * into saved;
    if not found then return null; end if;
  end if;
  return to_jsonb(saved);
end;
$$;

create function public.portal_assign_event(media_id uuid, new_event_id uuid, previous_event_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform members_private.require_admin();
  update members_private.videos v set event_id=new_event_id
    where v.id=media_id and v.status='approved' and v.deleted_at is null
      and v.event_id is not distinct from previous_event_id;
  return found;
end;
$$;

-- El servicio conserva las cuotas, la autorización y el protocolo de subida
-- existentes. La creación del envío y su asociación se confirman juntas.
create function public.portal_event_start(input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  selected uuid := (input->>'event_id')::uuid;
  proposed text := input->>'suggested_event';
  result jsonb;
begin
  if selected is not null and not exists(select from members_private.gallery_events where id=selected) then
    return '{"invalid_event":true}'::jsonb;
  end if;
  result := public.portal_content_start(input);
  if result ? 'id' then
    update members_private.videos set event_id=selected, suggested_event=proposed
      where id=(result->>'id')::uuid;
  end if;
  return result;
end;
$$;

-- La primera decisión reserva también el destino. Un reintento después de un
-- fallo de Drive solo puede completar esa misma decisión. Nunca se crea un
-- evento al subir, rechazar o mover un archivo antes de confirmar su destino.
create function public.portal_event_review(operation text, input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  item uuid := (input->>'id')::uuid;
  requested text := input->>'decision';
  selected uuid;
  proposed text;
  entry members_private.videos;
  result jsonb;
begin
  if operation='claim' then
    if public.portal_content_service('can_review', input) is distinct from 'true'::jsonb then return null; end if;
    if requested='approved' then
      selected := (input->>'event_id')::uuid;
      proposed := input->>'suggested_event';
      if selected is not null and not exists(select from members_private.gallery_events where id=selected) then
        return '{"invalid_event":true}'::jsonb;
      end if;
    end if;
    select * into entry from members_private.videos where id=item for update;
    if not found then return null; end if;
    -- Si la respuesta se perdió tras confirmar Drive, devolver éxito solo
    -- para el mismo destino. Nunca heredar el evento de otra decisión.
    if entry.status=requested and requested in ('approved','rejected') then
      if (proposed is null and entry.event_id is not distinct from selected)
        or (proposed is not null and exists(select from members_private.gallery_events e
          where e.id=entry.event_id and lower(e.name)=lower(proposed))) then
        return to_jsonb(entry);
      end if;
      return null;
    end if;
    if entry.status<>'pending' or (entry.decision is not null and
      (entry.event_id is distinct from selected or entry.suggested_event is distinct from proposed)) then
      return null;
    end if;
    result := public.portal_content_service('claim',input);
    if result is null then return null; end if;
    update members_private.videos set event_id=selected, suggested_event=proposed
      where id=item returning * into entry;
  elsif operation='decide' then
    result := public.portal_content_service('decide',input);
    if result is null then return null; end if;
    proposed := result->>'suggested_event';
    if requested='approved' and proposed is not null then
      -- Un lote se revisa archivo a archivo. Reutilizar la primera grafía
      -- aceptada también cuando dos administradores aprueban simultáneamente.
      insert into members_private.gallery_events as existing(name) values (proposed)
        on conflict (lower(name)) do update set name=existing.name returning id into selected;
      update members_private.videos set event_id=selected, suggested_event=null
        where id=item returning * into entry;
    else
      return result;
    end if;
  else raise invalid_parameter_value;
  end if;
  return to_jsonb(entry);
end;
$$;

-- Ampliar las consultas actuales sin cambiar la firma de las versiones antiguas.
create function public.portal_event_queue()
returns table(id uuid, title text, callsign text, bytes integer, submitted_at timestamptz,
  decision text, mime_type text, event_id uuid, event_name text, suggested_event text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform members_private.require_admin();
  return query
    select q.id,q.title,q.callsign,q.bytes,q.submitted_at,q.decision,q.mime_type,v.event_id,e.name,v.suggested_event
    from public.portal_content_queue() q
    join members_private.videos v on v.id=q.id left join members_private.gallery_events e on e.id=v.event_id
    order by q.submitted_at,q.id;
end;
$$;

create function public.portal_event_library(page_offset integer default 0)
returns table(id uuid, title text, mime_type text, has_cover boolean, event_id uuid, event_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform members_private.require_admin();
  return query
    select q.id,q.title,q.mime_type,q.has_cover,v.event_id,e.name
    from public.portal_media_library(page_offset) with ordinality q
    join members_private.videos v on v.id=q.id left join members_private.gallery_events e on e.id=v.event_id
    order by q.ordinality;
end;
$$;

-- Solo se publica información de eventos si el archivo figura tanto en
-- la galería aprobada como en la carpeta de Drive correspondiente.
create function public.portal_gallery_entries(drive_ids text[], photos boolean)
returns table(id uuid, title text, has_cover boolean, event_id uuid, event_name text)
language sql stable security definer set search_path = '' as $$
  with media as (
    select p.id,null::text as title,false as has_cover,p.ordinality from public.portal_photo_gallery(drive_ids) with ordinality p where photos
    union all
    select c.id,c.title,c.has_cover,c.ordinality from public.portal_video_gallery(drive_ids) with ordinality c where not photos
  )
  select m.id,m.title,m.has_cover,v.event_id,e.name
    from media m join members_private.videos v on v.id=m.id
    left join members_private.gallery_events e on e.id=v.event_id
    where v.status='approved' and v.deleted_at is null order by m.ordinality;
$$;

revoke all on function public.portal_gallery_events(), public.portal_save_event(uuid,text,text),
  public.portal_assign_event(uuid,uuid,uuid), public.portal_event_queue(), public.portal_event_library(integer),
  public.portal_event_start(jsonb), public.portal_event_review(text,jsonb), public.portal_gallery_entries(text[],boolean)
  from public, anon, authenticated;
grant execute on function public.portal_gallery_events(), public.portal_save_event(uuid,text,text),
  public.portal_assign_event(uuid,uuid,uuid), public.portal_event_queue(), public.portal_event_library(integer) to authenticated;
grant execute on function public.portal_event_start(jsonb), public.portal_event_review(text,jsonb),
  public.portal_gallery_entries(text[],boolean) to service_role;
notify pgrst, 'reload schema';
