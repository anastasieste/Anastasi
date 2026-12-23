-- La página envía solo los campos editados. Los demás conservan su valor actual.
create function public.portal_save_profile(owner_id uuid, changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if owner_id is null or owner_id is distinct from auth.uid() then
    raise insufficient_privilege;
  end if;

  -- Espera cualquier cambio de rol o suspensión antes de comprobar los permisos.
  perform 1 from members_private.profiles p where p.user_id=owner_id for update;
  perform members_private.require_member();
  if jsonb_typeof(changes) is distinct from 'object' or changes='{}'::jsonb then
    raise exception using errcode='22023', message='Se requiere al menos un cambio de perfil.';
  end if;
  if changes ? 'show_event_delete_notice' then
    perform members_private.require_admin();
  end if;

  if exists (
    select from jsonb_each(changes)
    where not (
      (key in ('full_name','biography','profile_details') and jsonb_typeof(value)='string')
      or (key in ('show_avatar','show_biography','show_full_name','show_details','show_activity',
                  'show_video_notice','show_event_delete_notice') and jsonb_typeof(value)='boolean')
    )
  ) then
    raise exception using errcode='22023', message='El perfil contiene un campo o valor no válido.';
  end if;
  if char_length(btrim(changes->>'full_name')) not between 3 and 100
    or char_length(btrim(changes->>'biography')) > 500
    or char_length(btrim(changes->>'profile_details')) > 300 then
    raise exception using errcode='22023', message='Revisa la longitud del nombre, la biografía y la información adicional.';
  end if;

  update members_private.profiles p set
    full_name=coalesce(btrim(changes->>'full_name'),p.full_name),
    biography=coalesce(btrim(changes->>'biography'),p.biography),
    profile_details=coalesce(btrim(changes->>'profile_details'),p.profile_details),
    show_avatar=coalesce((changes->>'show_avatar')::boolean,p.show_avatar),
    show_biography=coalesce((changes->>'show_biography')::boolean,p.show_biography),
    show_full_name=coalesce((changes->>'show_full_name')::boolean,p.show_full_name),
    show_details=coalesce((changes->>'show_details')::boolean,p.show_details),
    show_activity=coalesce((changes->>'show_activity')::boolean,p.show_activity),
    show_video_notice=coalesce((changes->>'show_video_notice')::boolean,p.show_video_notice),
    show_event_delete_notice=coalesce((changes->>'show_event_delete_notice')::boolean,p.show_event_delete_notice)
  where p.user_id=owner_id;
end;
$$;

revoke all on function public.portal_save_profile(uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.portal_save_profile(uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
