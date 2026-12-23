begin;
do $$
declare
  member constant uuid := gen_random_uuid();
  admin constant uuid := gen_random_uuid();
  pending constant uuid := gen_random_uuid();
  suspended constant uuid := gen_random_uuid();
  unconfirmed constant uuid := gen_random_uuid();
  banned constant uuid := gen_random_uuid();
  actor uuid;
  invalid_change jsonb;
  expected jsonb;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    select id, id::text||'@example.invalid', case when id<>unconfirmed then now() end,
      jsonb_build_object('full_name','Perfil QA','callsign','PROFILEQA-'||i,'squad','ANS098')
    from unnest(array[member,admin,pending,suspended,unconfirmed,banned]) with ordinality u(id,i);
  update members_private.profiles set status='approved' where user_id in (member,admin,suspended,unconfirmed,banned);
  update members_private.profiles set suspended_at=now(),suspension_reason='QA' where user_id=suspended;
  update auth.users set banned_until=now()+interval '1 day' where id=banned;
  insert into members_private.administrators values (admin),(suspended);
  select to_jsonb(p) into expected from members_private.profiles p where user_id=member;

  set local role anon;
  perform set_config('request.jwt.claim.sub',member::text,true);
  begin perform public.portal_save_profile(member,'{"full_name":"Anónimo"}'); raise exception 'Acceso anónimo';
  exception when insufficient_privilege then null; end;

  set local role authenticated;
  foreach actor in array array[pending,suspended,unconfirmed,banned] loop
    perform set_config('request.jwt.claim.sub',actor::text,true);
    begin perform public.portal_save_profile(actor,'{"show_activity":true}'); raise exception 'Cuenta inactiva';
    exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub','',true);
  begin perform public.portal_save_profile(member,'{"show_activity":true}'); raise exception 'Sin sesión';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',member::text,true);
  begin perform public.portal_save_profile(null,'{"show_activity":true}'); raise exception 'Sin propietario';
  exception when insufficient_privilege then null; end;
  begin
    perform public.portal_save_profile(member,'{"biography":"Cambio parcial","show_event_delete_notice":false}');
    raise exception 'Un miembro pudo configurar el aviso de administrador';
  exception when insufficient_privilege then null; end;

  foreach invalid_change in array array[
    null::jsonb,'null','{}','[]','true','{"full_name":null}','{"biography":4}','{"profile_details":{}}',
    '{"show_video_notice":"false"}','{"show_avatar":0}','{"show_activity":null}',
    '{"full_name":"  QA  "}',jsonb_build_object('full_name',repeat('a',101)),
    jsonb_build_object('biography',repeat('b',501)),jsonb_build_object('profile_details',repeat('c',301)),
    '{"show_details":true,"member_role":"administrator"}','{"status":"approved"}','{"callsign":"Otro"}',
    '{"squad":"ANSG52"}','{"email":"otro@example.invalid"}','{"password":"QA"}','{"avatar":"archivo"}'
  ] loop
    begin perform public.portal_save_profile(member,invalid_change); raise exception 'Cambio aceptado: %',invalid_change;
    exception when invalid_parameter_value then null; end;
  end loop;

  perform public.portal_save_profile(member,'{
    "full_name":"  Ana QA  ","biography":"  Mi biografía  ","profile_details":"  Mi equipo  ",
    "show_avatar":false,"show_biography":true,"show_full_name":true,"show_details":true,
    "show_activity":true,"show_video_notice":false
  }');
  expected := expected || '{
    "full_name":"Ana QA","biography":"Mi biografía","profile_details":"Mi equipo",
    "show_avatar":false,"show_biography":true,"show_full_name":true,"show_details":true,
    "show_activity":true,"show_video_notice":false
  }'::jsonb;
  reset role;
  if (select to_jsonb(p) from members_private.profiles p where user_id=member) is distinct from expected then
    raise exception 'No se guardó el perfil completo o se modificaron campos ajenos';
  end if;

  -- Otros flujos también cambian los avisos. Una edición parcial debe respetar el valor más reciente.
  set local role authenticated;
  perform public.portal_video_notice(true);
  perform public.portal_save_profile(member,'{"biography":"  ","show_details":false}');
  expected := expected || '{"biography":"","show_details":false,"show_video_notice":true}'::jsonb;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  begin perform public.portal_save_profile(member,'{"show_avatar":true}'); raise exception 'Edición ajena';
  exception when insufficient_privilege then null; end;
  perform public.portal_save_profile(admin,'{"full_name":"Admin QA","show_video_notice":false,"show_event_delete_notice":false}');
  if public.portal_event_delete_notice() is not false or public.portal_video_notice() is not false
    or (select full_name from public.portal_own_profile()) is distinct from 'Admin QA' then
    raise exception 'No se guardaron juntos el perfil y los avisos del administrador';
  end if;
  perform public.portal_save_profile(admin,'{"show_video_notice":true}');
  if public.portal_event_delete_notice() is not false or public.portal_video_notice() is not true then
    raise exception 'Los dos avisos no son independientes';
  end if;
  reset role;
  if (select to_jsonb(p) from members_private.profiles p where user_id=member) is distinct from expected then
    raise exception 'Se sobrescribieron cambios del miembro';
  end if;
end;
$$;
rollback;
