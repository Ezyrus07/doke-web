-- Três rascunhos por pedido e etapa. Somente rascunhos novos e vencidos
-- entram na limpeza, pelo Storage API. Arquivos anteriores ficam preservados.
begin;

create table private.service_evidence_drafts (
  object_path text primary key,
  order_id uuid not null,
  actor_id uuid not null,
  stage text not null check (stage in ('client_decision', 'professional_response')),
  fingerprint text not null,
  state text not null default 'draft' check (state in ('draft', 'attached', 'retired', 'removed')),
  expires_at timestamptz not null default (now() + interval '24 hours')
);
alter table private.service_evidence_drafts enable row level security;
revoke all on private.service_evidence_drafts from public, anon, authenticated, service_role;
create index service_evidence_drafts_slots on private.service_evidence_drafts (order_id, stage)
  where state = 'draft';
create index service_evidence_drafts_cleanup on private.service_evidence_drafts (expires_at, object_path)
  where state in ('draft', 'retired');

create function public.reserve_service_evidence_draft(p_order_id uuid, p_actor_id uuid, p_fingerprint text, p_extension text)
returns text language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_stage text;
  v_path text;
begin
  if p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or p_extension is null or p_extension not in ('jpg', 'jpeg', 'png', 'webp') then
    raise exception using errcode = '22023', message = 'DOKE_EVIDENCE_DRAFT_INVALID';
  end if;
  select case when o.client_id = p_actor_id and o.status = 'in_progress' then 'client_decision'
              when o.professional_id = p_actor_id and o.status = 'disputed' then 'professional_response' end
    into v_stage from public.orders o join public.users u on u.id = p_actor_id and u.status = 'active'
   where o.id = p_order_id for update of o;
  if v_stage is null then
    raise exception using errcode = '42501', message = 'DOKE_EVIDENCE_DRAFT_FORBIDDEN';
  end if;
  select object_path into v_path from private.service_evidence_drafts
   where order_id = p_order_id and actor_id = p_actor_id and stage = v_stage
     and state = 'draft' and fingerprint = p_fingerprint and expires_at > now()
   limit 1 for update;
  if found then
    update private.service_evidence_drafts set expires_at = now() + interval '24 hours' where object_path = v_path;
    return v_path;
  end if;
  -- Retirados ainda ocupam a vaga até o Storage confirmar a remoção.
  if (select count(*) from private.service_evidence_drafts
      where order_id = p_order_id and stage = v_stage and state in ('draft', 'retired')) >= 3 then
    raise exception using errcode = '23514', message = 'DOKE_EVIDENCE_DRAFT_LIMIT';
  end if;
  v_path := p_order_id::text || '/' || p_actor_id::text || '/' || gen_random_uuid()::text || '.' || p_extension;
  insert into private.service_evidence_drafts (object_path, order_id, actor_id, stage, fingerprint)
  values (v_path, p_order_id, p_actor_id, v_stage, p_fingerprint);
  return v_path;
end $$;

create or replace function private.order_evidence_path(p_order_id uuid, p_actor_id uuid, p_path text)
returns text language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_path text := btrim(coalesce(p_path, ''));
  v_state text;
begin
  if v_path = '' then return null; end if;
  select state into v_state from private.service_evidence_drafts where object_path = v_path for update;
  if v_state in ('retired', 'removed') or not exists (
    select 1 from storage.objects file
    where file.bucket_id = 'order-evidence-verified' and file.name = v_path
      and file.name like p_order_id::text || '/' || p_actor_id::text || '/%'
  ) then
    raise exception using errcode = '23514', message = 'DOKE_FINANCE_SANDBOX_EVIDENCE_INVALID';
  end if;
  -- A marca acompanha a transação que grava a conclusão ou contestação.
  update private.service_evidence_drafts set state = 'attached' where object_path = v_path and state = 'draft';
  return v_path;
end $$;

create function public.claim_service_evidence_cleanup(p_limit integer default 100)
returns table(object_path text) language sql security definer set search_path = pg_catalog as $$
  with candidates as (
    select d.object_path from private.service_evidence_drafts d
    where d.state in ('draft', 'retired') and d.expires_at <= now()
      and not exists (select 1 from public.order_completions c where c.order_id = d.order_id and c.evidence_path = d.object_path)
      and not exists (select 1 from public.payment_disputes p where p.order_id = d.order_id
        and d.object_path in (p.metadata->>'evidencePath', p.metadata->>'responsePhotoPath'))
    order by d.expires_at, d.object_path
    limit least(100, greatest(1, coalesce(p_limit, 100)))
    for update of d skip locked
  )
  update private.service_evidence_drafts d set state = 'retired', expires_at = now() + interval '15 minutes'
  from candidates c where d.object_path = c.object_path
  returning d.object_path
$$;

create function public.finish_service_evidence_cleanup(p_path text)
returns void language sql security definer set search_path = pg_catalog as $$
  update private.service_evidence_drafts set state = 'removed'
  where object_path = p_path and state = 'retired'
$$;

revoke all on function public.reserve_service_evidence_draft(uuid, uuid, text, text),
  public.claim_service_evidence_cleanup(integer), public.finish_service_evidence_cleanup(text)
  from public, anon, authenticated, service_role;
grant execute on function public.reserve_service_evidence_draft(uuid, uuid, text, text),
  public.claim_service_evidence_cleanup(integer), public.finish_service_evidence_cleanup(text) to service_role;

commit;
