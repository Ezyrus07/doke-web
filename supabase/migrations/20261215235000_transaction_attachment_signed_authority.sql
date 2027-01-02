begin;

-- Keep attachment upload confirmation and storage ownership in the existing server boundary.

create or replace function public.prepare_transaction_attachment_uploads_internal(
  p_actor_id uuid,
  p_resource_kind text,
  p_resource_ref text,
  p_files jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  normalized_kind text := pg_catalog.lower(trim(coalesce(p_resource_kind, '')));
  resource_id uuid;
  file_value jsonb;
  file_name text;
  mime_type text;
  size_bytes bigint;
  extension text;
  attachment_id uuid;
  object_path text;
  items jsonb := '[]'::jsonb;
begin
  if p_actor_id is null then
    raise exception 'DOKE_ATTACHMENT_AUTH_REQUIRED' using errcode = '42501';
  end if;

  if normalized_kind not in ('order', 'conversation') then
    raise exception 'DOKE_ATTACHMENT_RESOURCE_KIND_INVALID' using errcode = '22023';
  end if;

  begin
    resource_id := p_resource_ref::uuid;
  exception when invalid_text_representation then
    resource_id := null;
  end;

  if resource_id is null and normalized_kind = 'order' then
    select order_row.id into resource_id
      from public.orders order_row
     where order_row.external_id = p_resource_ref
     limit 1;
  elsif resource_id is null and normalized_kind = 'conversation' then
    select conversation.id into resource_id
      from public.conversations conversation
     where conversation.external_id = p_resource_ref
     limit 1;
  end if;

  if resource_id is null then
    raise exception 'DOKE_ATTACHMENT_RESOURCE_NOT_FOUND' using errcode = 'P0002';
  end if;

  if not private.transaction_attachment_actor_can_access(p_actor_id, normalized_kind, resource_id) then
    raise exception 'DOKE_ATTACHMENT_RESOURCE_FORBIDDEN' using errcode = '42501';
  end if;

  if pg_catalog.jsonb_typeof(p_files) is distinct from 'array'
     or pg_catalog.jsonb_array_length(p_files) < 1
     or pg_catalog.jsonb_array_length(p_files) > 8 then
    raise exception 'DOKE_ATTACHMENT_FILE_COUNT_INVALID' using errcode = '22023';
  end if;

  for file_value in select value from pg_catalog.jsonb_array_elements(p_files)
  loop
    file_name := pg_catalog.left(trim(coalesce(file_value->>'name', 'anexo')), 180);
    mime_type := pg_catalog.lower(trim(coalesce(file_value->>'type', '')));
    begin
      size_bytes := (file_value->>'size')::bigint;
    exception when invalid_text_representation then
      size_bytes := -1;
    end;

    if mime_type not in (
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'application/pdf', 'video/mp4', 'video/webm'
    ) and not (normalized_kind = 'conversation' and mime_type in ('audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg')) then
      raise exception 'DOKE_ATTACHMENT_MIME_INVALID' using errcode = '22023';
    end if;
    if size_bytes is null or size_bytes <= 0 or size_bytes > 10485760 then
      raise exception 'DOKE_ATTACHMENT_SIZE_INVALID' using errcode = '22023';
    end if;

    extension := case mime_type
      when 'image/jpeg' then '.jpg'
      when 'image/png' then '.png'
      when 'image/webp' then '.webp'
      when 'image/gif' then '.gif'
      when 'application/pdf' then '.pdf'
      when 'video/mp4' then '.mp4'
      when 'video/webm' then '.webm'
      when 'audio/webm' then '.webm'
      when 'audio/mp4' then '.m4a'
      when 'audio/ogg' then '.ogg'
      when 'audio/mpeg' then '.mp3'
      else ''
    end;

    attachment_id := gen_random_uuid();
    object_path := (
      case when normalized_kind = 'conversation' then 'conversations' else 'orders' end
      || '/' || resource_id::text
      || '/' || p_actor_id::text
      || '/' || attachment_id::text || extension
    );

    insert into private.transaction_attachment_lifecycle (
      id,
      actor_id,
      resource_kind,
      resource_id,
      bucket_id,
      object_path,
      original_name,
      mime_type,
      size_bytes,
      status,
      intent_expires_at
    ) values (
      attachment_id,
      p_actor_id,
      normalized_kind,
      resource_id,
      'transaction-attachments',
      object_path,
      file_name,
      mime_type,
      size_bytes,
      'pending',
      pg_catalog.now() + interval '2 hours'
    );

    items := items || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'attachmentId', attachment_id,
      'bucket', 'transaction-attachments',
      'path', object_path,
      'name', file_name,
      'type', mime_type,
      'size', size_bytes,
      'expiresAt', pg_catalog.now() + interval '2 hours'
    ));
  end loop;

  return pg_catalog.jsonb_build_object('items', items);
end;
$$;

create or replace function public.confirm_transaction_attachment_uploads_internal(
  p_actor_id uuid,
  p_attachment_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  attachment_id uuid;
  lifecycle private.transaction_attachment_lifecycle;
  object_metadata jsonb;
  items jsonb := '[]'::jsonb;
begin
  if p_actor_id is null then
    raise exception 'DOKE_ATTACHMENT_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_attachment_ids is null or pg_catalog.cardinality(p_attachment_ids) < 1
     or pg_catalog.cardinality(p_attachment_ids) > 8 then
    raise exception 'DOKE_ATTACHMENT_CONFIRMATION_INVALID' using errcode = '22023';
  end if;

  foreach attachment_id in array p_attachment_ids
  loop
    select *
      into lifecycle
      from private.transaction_attachment_lifecycle row_value
     where row_value.id = attachment_id
       and row_value.actor_id = p_actor_id
     for update;

    if lifecycle.id is null then
      raise exception 'DOKE_ATTACHMENT_NOT_FOUND' using errcode = 'P0002';
    end if;
    if lifecycle.status not in ('pending', 'uploaded', 'attached')
       or (lifecycle.status = 'pending' and lifecycle.intent_expires_at <= pg_catalog.now()) then
      -- An expired intent cannot succeed on retry. Reserve 40001 for serialization failures.
      raise exception 'DOKE_ATTACHMENT_UPLOAD_INTENT_EXPIRED' using errcode = 'P0001';
    end if;
    if not private.transaction_attachment_actor_can_access(
      p_actor_id, lifecycle.resource_kind, lifecycle.resource_id
    ) then
      raise exception 'DOKE_ATTACHMENT_RESOURCE_FORBIDDEN' using errcode = '42501';
    end if;
    select object_row.metadata into object_metadata
      from storage.objects object_row
     where object_row.bucket_id = lifecycle.bucket_id
       and object_row.name = lifecycle.object_path
       and object_row.owner_id = p_actor_id::text;

    if not found then
      raise exception 'DOKE_ATTACHMENT_UPLOAD_NOT_FOUND' using errcode = 'P0002';
    end if;
    if (object_metadata ->> 'size') is distinct from lifecycle.size_bytes::text
       or lower(split_part(object_metadata ->> 'mimetype', ';', 1)) is distinct from lifecycle.mime_type then
      raise exception 'DOKE_ATTACHMENT_UPLOAD_METADATA_MISMATCH' using errcode = '23514';
    end if;

    if lifecycle.status = 'pending' then
      update private.transaction_attachment_lifecycle
         set status = case when lifecycle.resource_kind = 'order' then 'attached' else 'uploaded' end,
             attached_at = case when lifecycle.resource_kind = 'order' then pg_catalog.now() else null end,
             uploaded_at = pg_catalog.now(),
             retain_until = case when lifecycle.resource_kind = 'conversation' then pg_catalog.now() + interval '24 hours' else null end,
             updated_at = pg_catalog.now(),
             last_error = null
       where id = attachment_id
       returning * into lifecycle;
    end if;

    items := items || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'attachmentId', lifecycle.id,
      'bucket', lifecycle.bucket_id,
      'path', lifecycle.object_path,
      'name', lifecycle.original_name,
      'type', lifecycle.mime_type,
      'size', lifecycle.size_bytes,
      'uploadedBy', lifecycle.actor_id,
      'status', lifecycle.status
    ));
  end loop;

  return pg_catalog.jsonb_build_object('items', items);
end;
$$;

create or replace function public.authorize_transaction_attachment_removal_internal(
  p_actor_id uuid,
  p_attachment_id uuid,
  p_reason text default 'user_removed'
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  lifecycle private.transaction_attachment_lifecycle;
begin
  select *
    into lifecycle
    from private.transaction_attachment_lifecycle row_value
   where row_value.id = p_attachment_id
   for update;

  if lifecycle.id is null then
    raise exception 'DOKE_ATTACHMENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if lifecycle.actor_id is distinct from p_actor_id then
    raise exception 'DOKE_ATTACHMENT_OWNERSHIP_FORBIDDEN' using errcode = '42501';
  end if;
  if not private.transaction_attachment_actor_can_access(
    p_actor_id, lifecycle.resource_kind, lifecycle.resource_id
  ) then
    raise exception 'DOKE_ATTACHMENT_RESOURCE_FORBIDDEN' using errcode = '42501';
  end if;
  if lifecycle.status = 'attached' then
    raise exception 'DOKE_ATTACHMENT_ATTACHED_REMOVAL_FORBIDDEN' using errcode = '42501';
  end if;

  -- Stop message binding before releasing the row lock to the Storage caller.
  if lifecycle.status <> 'removed' then
    update private.transaction_attachment_lifecycle
       set status = 'expired', retain_until = now() + interval '5 minutes', updated_at = now()
     where id = lifecycle.id;
  end if;

  return pg_catalog.jsonb_build_object(
    'attachmentId', lifecycle.id,
    'bucket', lifecycle.bucket_id,
    'path', lifecycle.object_path,
    'status', lifecycle.status
  );
end;
$$;

-- Bind confirmed conversation files in the same transaction that persists the message.
create function private.bind_confirmed_message_attachments()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  entry jsonb;
  bound_id uuid;
begin
  for entry in select value from jsonb_array_elements(coalesce(new.attachments, '[]'::jsonb))
  loop
    update private.transaction_attachment_lifecycle lifecycle
       set status = 'attached', message_id = new.id,
           attached_at = now(), retain_until = null, updated_at = now()
     where lifecycle.object_path = entry ->> 'path'
       and lifecycle.actor_id = new.sender_id
       and lifecycle.resource_kind = 'conversation'
       and lifecycle.resource_id = new.conversation_id
       and lifecycle.status = 'uploaded'
       and lifecycle.retain_until > now()
     returning lifecycle.id into bound_id;
    if bound_id is null then
      raise exception 'DOKE_ATTACHMENT_MESSAGE_BINDING_INVALID' using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.bind_confirmed_message_attachments() from public, anon, authenticated, service_role;

create trigger trg_bind_confirmed_message_attachments
after insert on public.messages
for each row execute function private.bind_confirmed_message_attachments();

-- Claim cleanup candidates atomically. A crashed worker leaves a bounded retry.
create or replace function public.list_transaction_attachment_cleanup_candidates_internal(p_limit integer default 100)
returns table (attachment_id uuid, bucket_id text, object_path text)
language sql
security definer
set search_path = pg_catalog
as $$
  with candidates as (
    select lifecycle.id
    from private.transaction_attachment_lifecycle lifecycle
    where (lifecycle.status = 'pending' and lifecycle.intent_expires_at <= now())
       or (lifecycle.status in ('uploaded', 'orphaned', 'expired', 'failed') and lifecycle.retain_until <= now())
    order by coalesce(lifecycle.retain_until, lifecycle.intent_expires_at), lifecycle.id
    limit greatest(1, least(coalesce(p_limit, 100), 500))
    for update skip locked
  )
  update private.transaction_attachment_lifecycle lifecycle
     set status = 'expired', retain_until = now() + interval '5 minutes', updated_at = now()
    from candidates
   where lifecycle.id = candidates.id
  returning lifecycle.id, lifecycle.bucket_id, lifecycle.object_path;
$$;

-- The old direct policy must not make upload independent of a reserved intent.
drop policy if exists transaction_attachments_participant_insert on storage.objects;
drop policy if exists transaction_attachments_owner_update on storage.objects;
drop policy if exists transaction_attachments_owner_delete on storage.objects;

commit;

