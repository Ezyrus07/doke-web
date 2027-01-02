-- Arquivos anteriores ao registro ficam fora da limpeza.
begin;

create table private.rental_photo_drafts (
  id uuid primary key default gen_random_uuid(),
  rental_id uuid not null,
  actor_id uuid not null,
  stage text not null check (stage in ('pickup', 'return', 'problem')),
  object_path text generated always as (actor_id::text || '/' || id::text) stored unique,
  state text not null default 'draft' check (state in ('draft', 'attached', 'retired', 'removed')),
  expires_at timestamptz not null default (now() + interval '24 hours')
);
alter table private.rental_photo_drafts enable row level security;
revoke all on private.rental_photo_drafts from public, anon, authenticated, service_role;
create index rental_photo_drafts_slots on private.rental_photo_drafts (rental_id, stage)
  where state in ('draft', 'retired');
create index rental_photo_drafts_cleanup on private.rental_photo_drafts (expires_at, id)
  where state in ('draft', 'retired');

create function public.reserve_rental_photo_draft(p_id uuid, p_stage text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_rental public.rental_requests;
  v_id uuid;
begin
  select r.* into v_rental from public.rental_requests r
  where r.id = p_id and v_actor in (r.renter_id, r.owner_id)
    and exists (select 1 from public.users u where u.id = v_actor and u.status = 'active')
  for update;
  if not found or v_rental.status <> 'accepted' or v_rental.paid_at is null
     or v_rental.deposit_returned_at is not null
     or not coalesce(case p_stage
       when 'pickup' then v_actor = v_rental.renter_id and v_rental.received_at is null
         and v_rental.starts_on <= (now() at time zone 'America/Sao_Paulo')::date
       when 'return' then v_actor = v_rental.renter_id and v_rental.received_at is not null and v_rental.returned_at is null
       when 'problem' then v_rental.problem_at is null
         and v_rental.starts_on <= (now() at time zone 'America/Sao_Paulo')::date
         and (v_rental.returned_at is null or v_rental.returned_at >= now() - interval '48 hours')
     end, false) then
    raise exception using errcode = '42501', message = 'DOKE_RENTAL_PHOTO_DRAFT_FORBIDDEN';
  end if;
  if (select count(*) from private.rental_photo_drafts
      where rental_id = p_id and stage = p_stage and state in ('draft', 'retired')) >= 3 then
    raise exception using errcode = '23514', message = 'DOKE_RENTAL_PHOTO_DRAFT_LIMIT';
  end if;
  insert into private.rental_photo_drafts (rental_id, actor_id, stage)
  values (p_id, v_actor, p_stage) returning id into v_id;
  return v_id;
end $$;

create function private.can_upload_rental_photo_draft(p_path text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from private.rental_photo_drafts
   where object_path = p_path and actor_id = auth.uid() and state = 'draft' and expires_at > now()
   for update;
  return found;
end $$;

alter policy rental_photos_upload on storage.objects with check (
  bucket_id = 'rental-photos' and private.can_upload_rental_photo_draft(name)
);

create function private.rental_photo_is_registered(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.rental_photo_drafts where object_path = p_path);
$$;

-- A remoção pelo navegador continua disponível apenas para fotos antigas sem vínculo.
alter policy rental_photos_remove on storage.objects using (
  bucket_id = 'rental-photos' and split_part(name, '/', 1) = (select auth.uid())::text
  and not private.rental_photo_taken(name) and not private.rental_photo_is_registered(name)
);

create function private.attach_rental_photo_draft() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_photo record; v_state text;
begin
  for v_photo in
    select * from (values
      ('pickup', new.renter_id, new.pickup_photo, old.pickup_photo),
      ('return', new.renter_id, new.return_photo, old.return_photo),
      ('problem', new.problem_by, new.problem_photo, old.problem_photo)
    ) as photos(stage, actor, photo_id, previous_id)
    where photo_id is not null and photo_id is distinct from previous_id
  loop
    select state into v_state from private.rental_photo_drafts
      where object_path = v_photo.actor::text || '/' || v_photo.photo_id::text for update;
    -- Preserva referências antigas, que nunca entram na limpeza automática.
    if not found then continue; end if;
    update private.rental_photo_drafts set state = 'attached'
     where object_path = v_photo.actor::text || '/' || v_photo.photo_id::text
       and rental_id = new.id and stage = v_photo.stage and state = 'draft';
    if not found then
      raise exception using errcode = '23514', message = 'DOKE_RENTAL_PHOTO_DRAFT_INVALID';
    end if;
  end loop;
  return new;
end $$;

create trigger rental_attach_photo_draft before update of pickup_photo, return_photo, problem_photo
on public.rental_requests for each row execute function private.attach_rental_photo_draft();

create function public.claim_rental_photo_cleanup(p_limit integer default 100)
returns table(object_path text) language sql security definer set search_path = '' as $$
  with due as (
    select d.id from private.rental_photo_drafts d
    where d.state in ('draft', 'retired') and d.expires_at <= now()
      and not private.rental_photo_taken(d.object_path)
    order by d.expires_at, d.id
    limit greatest(1, least(100, coalesce(p_limit, 100)))
    for update of d skip locked
  )
  update private.rental_photo_drafts d set state = 'retired', expires_at = now() + interval '15 minutes'
  from due where d.id = due.id returning d.object_path
$$;

create function public.finish_rental_photo_cleanup(p_path text) returns void
language sql security definer set search_path = '' as $$
  update private.rental_photo_drafts set state = 'removed' where object_path = p_path and state = 'retired'
$$;

revoke all on function public.reserve_rental_photo_draft(uuid, text), private.can_upload_rental_photo_draft(text),
  private.rental_photo_is_registered(text), private.attach_rental_photo_draft(),
  public.claim_rental_photo_cleanup(integer), public.finish_rental_photo_cleanup(text)
  from public, anon, authenticated, service_role;
grant execute on function public.reserve_rental_photo_draft(uuid, text), private.can_upload_rental_photo_draft(text),
  private.rental_photo_is_registered(text) to authenticated;
grant execute on function public.claim_rental_photo_cleanup(integer), public.finish_rental_photo_cleanup(text) to service_role;

commit;
