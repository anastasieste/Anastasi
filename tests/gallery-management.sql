begin;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('c6170000-0000-0000-0000-000000000001','gallery-admin@example.invalid',now(),
  '{"full_name":"Galería QA","callsign":"GALLERYQA-ADMIN","squad":"ANS098"}'),
 ('c6170000-0000-0000-0000-000000000002','gallery-member@example.invalid',now(),
  '{"full_name":"Galería QA","callsign":"GALLERYQA-MEMBER","squad":"ANS098"}');
update members_private.profiles set status='approved' where callsign like 'GALLERYQA-%';
insert into members_private.administrators values ('c6170000-0000-0000-0000-000000000001');
update members_private.media_settings set revision=0, selection=null, show_group=true;
insert into members_private.videos(id, title, bytes, drive_id, status, decision, decided_at, mime_type) values
 ('c6170000-0000-0000-0000-000000000003','Foto',300,'approved-img','approved','approved',now()-interval '1 day','image/jpeg'),
 ('c6170000-0000-0000-0000-000000000004','Video',300,'approved-mp4','approved','approved',now(),'video/mp4'),
 ('c6170000-0000-0000-0000-000000000005','Pendiente',300,'pending-img','pending',null,null,'image/png');

set local role anon;
do $$
begin
  if public.portal_media_settings() <> '{"selection":null,"show_group":true,"revision":0}'::jsonb then
    raise exception 'Configuración inicial incorrecta';
  end if;
  begin perform public.portal_media_library(); raise exception 'Biblioteca pública';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_finish_trash(null,null,null); raise exception 'Borrado público';
  exception when insufficient_privilege then null; end;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','c6170000-0000-0000-0000-000000000002',true);
do $$
begin
  begin perform public.portal_group_visibility(false); raise exception 'Un miembro ocultó la foto';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_media_library(); raise exception 'Un miembro vio la biblioteca';
  exception when insufficient_privilege then null; end;
end;
$$;
select set_config('request.jwt.claim.sub','c6170000-0000-0000-0000-000000000001',true);
do $$
begin
  if exists(select from public.portal_media_library() where id='c6170000-0000-0000-0000-000000000005')
    or not exists(select from public.portal_media_library() where id='c6170000-0000-0000-0000-000000000003') then
    raise exception 'Contenido incorrecto en biblioteca';
  end if;
  perform public.portal_group_visibility(false);
  if public.portal_media_settings()->'show_group'<>'false'::jsonb then raise exception 'Visibilidad incorrecta'; end if;
  begin perform public.portal_save_carousel(auth.uid(),0,array['local:grupal-provisional']); raise exception 'Guardado sin Drive';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_finish_trash(auth.uid(),null,null); raise exception 'Borrado sin Drive';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
insert into members_private.videos(title, bytes, drive_id, status, decision, decided_at, mime_type)
  select 'Foto reciente',300,'recent-'||i,'approved','approved',now(),'image/jpeg' from generate_series(1,100) i;
set local role authenticated;
do $$
begin
  if not exists(select from public.portal_media_library(100) where id='c6170000-0000-0000-0000-000000000003')
    then raise exception 'Falta la segunda página de la biblioteca'; end if;
end;
$$;
reset role;
set local role service_role;
do $$
declare
  admin constant uuid := 'c6170000-0000-0000-0000-000000000001';
  member constant uuid := 'c6170000-0000-0000-0000-000000000002';
  photo constant uuid := 'c6170000-0000-0000-0000-000000000003';
  video constant uuid := 'c6170000-0000-0000-0000-000000000004';
  pending constant uuid := 'c6170000-0000-0000-0000-000000000005';
  chosen constant text := 'gallery:' || photo::text;
  fallback constant text := 'local:grupal-provisional';
  ten constant text[] := array(select 'carousel:fixture-photo-'||i from generate_series(1,10) i);
  ids constant text[] := array(select 'recent-'||i from generate_series(1,100) i) || array['approved-img'];
  result jsonb;
begin
  begin perform public.portal_save_carousel(member,0,ten); raise exception 'Actor no autorizado';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_finish_trash(member,photo,'approved-img'); raise exception 'Borrado sin permisos';
  exception when insufficient_privilege then null; end;
  begin perform public.portal_save_carousel(admin,0,array[]::text[]); raise exception 'Sin fotos';
  exception when invalid_parameter_value then null; end;
  begin perform public.portal_save_carousel(admin,0,ten || array[chosen]); raise exception 'Más de 10 fotos';
  exception when invalid_parameter_value then null; end;
  begin perform public.portal_save_carousel(admin,0,array[chosen,chosen]); raise exception 'Foto repetida';
  exception when invalid_parameter_value then null; end;
  if public.portal_save_carousel(admin,0,array['gallery:' || pending]) is not null
    or public.portal_save_carousel(admin,0,array['gallery:' || video]) is not null then
    raise exception 'Se aceptó una foto pendiente o un video';
  end if;
  result := public.portal_save_carousel(admin,0,ten);
  if result->'selection' is distinct from to_jsonb(ten) or result->>'revision'<>'1' then raise exception 'Orden incorrecto'; end if;
  if public.portal_save_carousel(admin,0,array[chosen]) is not null then raise exception 'Sobrescritura obsoleta'; end if;
  perform public.portal_save_carousel(admin,1,array[chosen,fallback]);
  if not exists(select from public.portal_photo_gallery(ids) where id=photo) then raise exception 'Foto fijada ausente'; end if;
  perform public.portal_save_carousel(admin,2,array[fallback]);
  if not exists(select from public.portal_photo_gallery(array['approved-img']) where id=photo) then raise exception 'Quitar borró la foto'; end if;
  perform public.portal_save_carousel(admin,3,array[chosen]);
  if public.portal_finish_trash(admin,pending,'pending-img') or public.portal_finish_trash(admin,photo,'another-img') then
    raise exception 'Se borró un archivo ajeno';
  end if;
  if not public.portal_finish_trash(admin,photo,'approved-img') or not public.portal_finish_trash(admin,photo,'approved-img')
      or not public.portal_finish_trash(admin,video,'approved-mp4') then raise exception 'Falló el borrado'; end if;
  if public.portal_media_settings() <> jsonb_build_object('revision',5,'selection',array[fallback],'show_group',false)
      or exists(select from public.portal_photo_gallery(array['approved-img']))
      or exists(select from public.portal_video_gallery(array['approved-mp4']))
      or public.portal_save_carousel(admin,5,array[chosen]) is not null then raise exception 'Publicación tras el borrado'; end if;
end;
$$;
reset role;
rollback;
