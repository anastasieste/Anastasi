create or replace function public.portal_content_start(input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := (input->>'actor')::uuid;
  mime text := input->>'mime_type';
  is_video boolean := mime = 'video/mp4';
  capacity integer := case when is_video then 5 else 10 end;
  submission members_private.videos;
begin
  perform pg_advisory_xact_lock(hashtextextended(actor_id::text, 41213));
  if not members_private.approved_member(actor_id) then return null; end if;

  if (select count(*) from members_private.videos v
      where v.author_id = actor_id and (v.mime_type = 'video/mp4') = is_video
        and (v.status = 'pending' or
          (v.status = 'uploading' and v.created_at > now() - interval '2 hours')))
      >= capacity then
    return '{"limit":true}'::jsonb;
  end if;

  insert into members_private.videos(author_id, title, bytes, drive_id, upload_url, cover, mime_type)
  values (actor_id, input->>'title', (input->>'bytes')::integer, input->>'drive_id',
    input->>'upload_url', input->>'cover', mime)
  returning * into submission;
  return to_jsonb(submission);
end;
$$;
