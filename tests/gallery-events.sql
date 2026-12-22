begin;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('e6170000-0000-0000-0000-000000000001','events-admin@example.invalid',now(),
  '{"full_name":"Eventos QA","callsign":"EVENTSQA-ADMIN","squad":"ANS098"}'),
 ('e6170000-0000-0000-0000-000000000002','events-member@example.invalid',now(),
  '{"full_name":"Eventos QA","callsign":"EVENTSQA-MEMBER","squad":"ANS098"}');
update members_private.profiles set status='approved' where callsign like 'EVENTSQA-%';
insert into members_private.administrators values ('e6170000-0000-0000-0000-000000000001');

set local role anon;
do $$
begin
  begin perform public.portal_gallery_events(); raise exception 'Catálogo abierto a visitantes';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_gallery_entries(array['qa-photo'],true); raise exception 'Consulta pública por ID de Drive';
  exception when insufficient_privilege then null; end;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','e6170000-0000-0000-0000-000000000002',true);
do $$
begin
  if not exists(select from public.portal_gallery_events() where name='OP Smile at Christmas 4') then
    raise exception 'El miembro no puede elegir el evento inicial';
  end if;
  begin perform public.portal_save_event(null,'Evento no autorizado',null); raise exception 'Un miembro creó un evento';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_assign_event(null,null,null); raise exception 'Un miembro pudo reasignar contenido';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_event_queue(); raise exception 'Un miembro vio las sugerencias';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_event_library(); raise exception 'Un miembro vio la biblioteca administrativa';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_event_start('{}'); raise exception 'Subida sin verificación del servicio';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_event_review('claim','{}'); raise exception 'Revisión sin verificación del servicio';
  exception when insufficient_privilege then null; end;
end;
$$;

-- Aprobación independiente del contenido y el destino. La reserva de una
-- decisión precede al movimiento en Drive y la confirmación puede reintentarse.
select set_config('request.jwt.claim.sub','e6170000-0000-0000-0000-000000000001',true);
do $$
declare
  admin constant uuid := auth.uid();
  member constant uuid := 'e6170000-0000-0000-0000-000000000002';
  original uuid := (select id from public.portal_gallery_events() where name='OP Smile at Christmas 4');
  other uuid;
  created uuid;
  upload jsonb := jsonb_build_object('actor',member,'bytes',750,'upload_url','upload','mime_type','image/png');
  claim jsonb;
  record_id uuid;
  ids uuid[] := '{}';
  i integer;
begin
  other := (public.portal_save_event(null,'  Encuentro   QA ',null)->>'id')::uuid;
  if not exists(select from public.portal_gallery_events() where id=other and name='Encuentro QA') then
    raise exception 'Falló la creación administrativa';
  end if;
  begin perform public.portal_save_event(null,'encuentro QA',null); raise exception 'Duplicado por mayúsculas';
  exception when unique_violation then null; end;
  begin perform public.portal_save_event(null,' ',null); raise exception 'Nombre vacío';
  exception when check_violation then null; end;

  set local role service_role;
  if public.portal_event_start(upload || jsonb_build_object('event_id',gen_random_uuid()))
      is distinct from '{"invalid_event":true}'::jsonb then raise exception 'Evento inexistente'; end if;
  for i in 1..5 loop
    record_id := (public.portal_event_start(upload || jsonb_build_object('title','Evento QA '||i,'drive_id','event-qa-'||i) ||
      case when i=1 then jsonb_build_object('event_id',original,'mime_type','video/mp4')
           when i<4 then '{"suggested_event":"Propuesta del lote"}'::jsonb
           else '{"suggested_event":"Propuesta descartada"}'::jsonb end)->>'id')::uuid;
    if public.portal_content_service('submit',jsonb_build_object('id',record_id,'actor',member)) is null then
      raise exception 'No se recibió el envío %',i;
    end if;
    ids := array_append(ids,record_id);
  end loop;
  if exists(select from public.portal_gallery_entries(array['event-qa-1'],false)) then
    raise exception 'Publicación antes de revisar';
  end if;

  set local role authenticated;
  if not exists(select from public.portal_event_queue() where id=ids[1] and event_id=original and event_name='OP Smile at Christmas 4')
    or not exists(select from public.portal_event_queue() where id=ids[2] and suggested_event='Propuesta del lote')
    or public.portal_assign_event(ids[2],other,null) then raise exception 'Cola de eventos incorrecta'; end if;

  for i in 1..5 loop
    -- 1 conserva el evento, 2 y 3 comparten la sugerencia corregida,
    -- 4 va a la galería general, 5 se rechaza por completo.
    claim := jsonb_build_object('id',ids[i],'actor',admin,'decision',case when i=5 then 'rejected' else 'approved' end)
      || case when i=1 then jsonb_build_object('event_id',original)
              when i=2 then '{"suggested_event":"Nombre corregido QA"}'::jsonb
              when i=3 then '{"suggested_event":"nombre corregido qa"}'::jsonb
              else '{}'::jsonb end;
    set local role service_role;
    if public.portal_event_review('claim',claim || jsonb_build_object('actor',member)) is not null then
      raise exception 'Un miembro aprobó su envío';
    end if;
    if public.portal_event_review('claim',claim)->>'id' is distinct from ids[i]::text then
      raise exception 'Falló la reserva %',i;
    end if;
    if i=2 then
      set local role authenticated;
      if exists(select from public.portal_gallery_events() where name in ('Nombre corregido QA','Propuesta del lote')) then
        raise exception 'La sugerencia se publicó antes de confirmar Drive';
      end if;
      set local role service_role;
      if public.portal_event_review('claim',claim || '{"suggested_event":"Otro destino"}') is not null
        or public.portal_event_review('claim',claim) is null then raise exception 'Reintento inseguro'; end if;
    end if;
    if public.portal_event_review('decide',claim)->>'status' is distinct from claim->>'decision' then
      raise exception 'Falló la confirmación %',i;
    end if;
    if public.portal_event_review('claim',claim)->>'status' is distinct from claim->>'decision' then
      raise exception 'Falló el reintento confirmado %',i;
    end if;
    if i<5 and public.portal_event_review('claim', (claim - 'suggested_event') ||
      jsonb_build_object('event_id',other)) is not null then
      raise exception 'Otro administrador cambió el destino de un envío aprobado';
    end if;
  end loop;
  if not exists(select from public.portal_gallery_entries(array['event-qa-1'],false) where event_id=original)
    or exists(select from public.portal_gallery_entries(array['event-qa-1'],true))
    or exists(select from public.portal_gallery_entries(array[]::text[],true))
    or exists(select from public.portal_gallery_entries(array['event-qa-5'],true))
    or not exists(select from public.portal_gallery_entries(array['event-qa-4'],true)
                  where id=ids[4] and event_id is null and event_name is null) then
    raise exception 'La galería no respeta la aprobación, el tipo o la carpeta de Drive';
  end if;
  set local role authenticated;
  created := (select id from public.portal_gallery_events() where name='Nombre corregido QA');
  if created is null or exists(select from public.portal_gallery_events()
       where name in ('Propuesta del lote','Propuesta descartada','nombre corregido qa'))
    or (select count(*) from public.portal_event_library() where id in (ids[2],ids[3]) and event_id=created) <> 2 then
    raise exception 'El lote no quedó unido bajo un solo evento corregido';
  end if;
  if public.portal_save_event(created,'Evento final QA','Nombre corregido QA')->>'id' is distinct from created::text
    or public.portal_save_event(created,'Cambio obsoleto','Nombre corregido QA') is not null then
    raise exception 'Conflicto al editar el nombre';
  end if;
  if not public.portal_assign_event(ids[2],other,created) or public.portal_assign_event(ids[2],null,created)
    or not public.portal_assign_event(ids[1],null,original) or public.portal_assign_event(ids[5],other,null) then
    raise exception 'Conflicto al reasignar contenido';
  end if;
  set local role service_role;
  if not exists(select from public.portal_gallery_entries(array['event-qa-3'],true) where event_name='Evento final QA')
    or not exists(select from public.portal_gallery_entries(array['event-qa-2'],true) where event_id=other)
    or not exists(select from public.portal_gallery_entries(array['event-qa-1'],false) where event_id is null) then
    raise exception 'La galería no reflejó el cambio de nombre o de asociación';
  end if;
end;
$$;
reset role;
rollback;
