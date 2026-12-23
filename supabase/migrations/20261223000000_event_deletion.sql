alter table members_private.profiles
  add column show_event_delete_notice boolean not null default true;

create function public.portal_event_delete_notice(show_notice boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare result boolean;
begin
  perform members_private.require_admin();
  if show_notice is null then
    select p.show_event_delete_notice into result
      from members_private.profiles p where p.user_id=auth.uid();
  else
    update members_private.profiles p set show_event_delete_notice=show_notice
      where p.user_id=auth.uid() returning p.show_event_delete_notice into result;
  end if;
  return result;
end;
$$;

create function public.portal_delete_event(event_id uuid, previous_name text, confirmed boolean, skip_notice boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare notice_required boolean;
begin
  perform members_private.require_admin();
  -- El bloqueo impide renombrar el evento o añadir referencias mientras se desvincula el contenido.
  perform 1 from members_private.gallery_events e
    where e.id=event_id and e.name=previous_name for update;
  if not found then return 'changed'; end if;

  if confirmed is not true then
    select p.show_event_delete_notice into notice_required
      from members_private.profiles p where p.user_id=auth.uid() for share;
    if notice_required is not false then return 'confirm_required'; end if;
  end if;

  -- Incluye los envíos pendientes y en curso. El carrusel conserva los mismos IDs.
  update members_private.videos v set event_id=null where v.event_id=portal_delete_event.event_id;
  delete from members_private.gallery_events e where e.id=event_id;
  if confirmed and skip_notice then
    perform public.portal_event_delete_notice(false);
  end if;
  return 'deleted';
end;
$$;

revoke all on function public.portal_event_delete_notice(boolean), public.portal_delete_event(uuid,text,boolean,boolean)
  from public, anon, authenticated;
grant execute on function public.portal_event_delete_notice(boolean), public.portal_delete_event(uuid,text,boolean,boolean)
  to authenticated;
notify pgrst, 'reload schema';
