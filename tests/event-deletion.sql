begin;
do $$
declare
  admin constant uuid := gen_random_uuid();
  other_admin constant uuid := gen_random_uuid();
  suspended constant uuid := gen_random_uuid();
  member constant uuid := gen_random_uuid();
  target constant uuid := gen_random_uuid();
  other constant uuid := gen_random_uuid();
  photo constant uuid := gen_random_uuid();
  actor uuid;
  empty_event uuid;
  expected_media jsonb;
  carousel jsonb;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    select id, id::text||'@example.invalid', now(),
      jsonb_build_object('full_name','Eventos QA','callsign','DELQA-'||i,'squad','ANS098')
    from unnest(array[admin,other_admin,suspended,member]) with ordinality u(id,i);
  update members_private.profiles set status='approved' where user_id in (admin,other_admin,suspended,member);
  update members_private.profiles set suspended_at=now(),suspension_reason='QA' where user_id=suspended;
  insert into members_private.administrators values (admin),(other_admin),(suspended);
  insert into members_private.gallery_events(id,name) values (target,'Encuentro QA'),(other,'Otro evento QA');

  insert into members_private.videos(id,author_id,title,bytes,drive_id,mime_type,status,decision,decided_at,
                                     cover,upload_url,event_id) values
    (photo,member,'Foto',300,'del-qa-photo','image/png','approved','approved',now(),null,null,target),
    (gen_random_uuid(),member,'Video',800,'del-qa-video','video/mp4','approved','approved',now(),
      'data:image/jpeg;base64,AAAA',null,target),
    (gen_random_uuid(),member,'Pendiente',400,'del-qa-pending','image/jpeg','pending','approved',null,null,null,target),
    (gen_random_uuid(),member,'En curso',900,'del-qa-upload','video/mp4','uploading',null,null,null,'upload',target),
    (gen_random_uuid(),member,'Otra foto',500,'del-qa-other','image/webp','approved','approved',now(),null,null,other);
  -- El único cambio permitido en los archivos es quitar la referencia al evento eliminado.
  select jsonb_agg(case when v.event_id=target then to_jsonb(v)||'{"event_id":null}'::jsonb else to_jsonb(v) end
                   order by v.id) into expected_media
    from members_private.videos v where v.drive_id like 'del-qa-%';
  update members_private.media_settings set selection=array['gallery:'||photo,'local:grupal-provisional'],revision=7;
  carousel := public.portal_media_settings();

  -- Incluso con el identificador de un administrador, el rol anónimo carece de permisos.
  foreach actor in array array[admin,member,suspended] loop
    if actor=admin then set local role anon; else set local role authenticated; end if;
    perform set_config('request.jwt.claim.sub',actor::text,true);
    begin perform public.portal_event_delete_notice(); raise exception 'Consulta sin permiso';
    exception when insufficient_privilege then null; end;
    begin perform public.portal_event_delete_notice(false); raise exception 'Preferencia sin permiso';
    exception when insufficient_privilege then null; end;
    begin perform public.portal_delete_event(target,'Encuentro QA',true,true); raise exception 'Borrado sin permiso';
    exception when insufficient_privilege then null; end;
  end loop;

  perform set_config('request.jwt.claim.sub',admin::text,true);
  if public.portal_event_delete_notice() is not true
    or public.portal_delete_event(target,'Encuentro QA',false,true) is distinct from 'confirm_required'
    or public.portal_delete_event(target,'Encuentro QA',null,true) is distinct from 'confirm_required' then
    raise exception 'Falta la confirmación inicial';
  end if;
  perform set_config('request.jwt.claim.sub',other_admin::text,true);
  perform public.portal_save_event(target,'Renombrado QA','Encuentro QA');
  perform set_config('request.jwt.claim.sub',admin::text,true);
  if public.portal_delete_event(target,'Encuentro QA',true,true) is distinct from 'changed' then
    raise exception 'Se aceptó el nombre anterior';
  end if;
  if public.portal_event_delete_notice() is not true
    or not exists(select from public.portal_event_library() where id=photo and event_id=target and event_name='Renombrado QA') then
    raise exception 'Un intento fallido cambió la preferencia o desvinculó la foto';
  end if;

  if public.portal_delete_event(target,'Renombrado QA',true,true) is distinct from 'deleted' then
    raise exception 'Falló el borrado confirmado';
  end if;
  if public.portal_event_delete_notice() is not false
    or exists(select from public.portal_gallery_events() where id=target)
    or not exists(select from public.portal_gallery_events() where id=other)
    or public.portal_media_settings() is distinct from carousel then
    raise exception 'Preferencia, catálogo o carrusel incorrectos tras el borrado';
  end if;
  empty_event := (public.portal_save_event(null,'Vacío QA',null)->>'id')::uuid;
  if public.portal_delete_event(empty_event,'Vacío QA',false,false) is distinct from 'deleted' then
    raise exception 'No se respetó la preferencia al eliminar un evento vacío';
  end if;
  perform set_config('request.jwt.claim.sub',other_admin::text,true);
  if public.portal_delete_event(target,'Renombrado QA',true,true) is distinct from 'changed'
    or public.portal_event_delete_notice() is not true then
    raise exception 'El segundo administrador perdió su aviso o volvió a borrar el evento';
  end if;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  if public.portal_event_delete_notice(true) is not true then raise exception 'No se reactivó el aviso'; end if;
  if public.portal_delete_event(other,'Otro evento QA',false,false) is distinct from 'confirm_required' then
    raise exception 'El servidor ignoró la reactivación del aviso';
  end if;
  empty_event := (public.portal_save_event(null,'Vacío QA',null)->>'id')::uuid;
  if public.portal_delete_event(empty_event,'Vacío QA',true,false) is distinct from 'deleted' then
    raise exception 'Falló el borrado sin desactivar el aviso';
  end if;
  if public.portal_event_delete_notice() is not true then raise exception 'Se desactivó el aviso sin permiso'; end if;

  set local role service_role;
  if not exists(select from public.portal_gallery_entries(array['del-qa-photo'],true)
                  where id=photo and event_id is null and event_name is null)
    or not exists(select from public.portal_gallery_entries(array['del-qa-video'],false)
                  where has_cover and event_id is null and event_name is null)
    or exists(select from public.portal_gallery_entries(array['del-qa-pending'],true))
    or exists(select from public.portal_gallery_entries(array['del-qa-upload'],false)) then
    raise exception 'La galería general no conservó la visibilidad original';
  end if;
  reset role;
  if (select jsonb_agg(to_jsonb(v) order by v.id) from members_private.videos v where v.drive_id like 'del-qa-%')
      is distinct from expected_media then
    raise exception 'Se perdieron archivos o cambiaron datos ajenos al evento';
  end if;
end;
$$;
rollback;
