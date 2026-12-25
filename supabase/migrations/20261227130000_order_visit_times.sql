-- Dia e hora combinados num pedido pago: um sugere, o outro aceita ou sugere outro.
-- Não mexe na situação do pedido nem na agenda por disponibilidade (schedule_reservations).
create table if not exists public.order_visit_times (
  order_id uuid primary key references public.orders(id) on delete cascade,
  starts_at timestamptz not null,
  proposed_by uuid not null references public.users(id),
  accepted_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.order_visit_times enable row level security;
revoke all on public.order_visit_times from anon, authenticated;
grant select on public.order_visit_times to authenticated;

-- Só quem está no pedido lê; ninguém grava direto na tabela.
drop policy if exists order_visit_times_participants on public.order_visit_times;
create policy order_visit_times_participants on public.order_visit_times for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id
    and (select auth.uid()) in (o.client_id, o.professional_id)));

create or replace function private.require_visit_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_status text;
begin
  select status into v_status from public.orders
  where id = p_order_id and (select auth.uid()) in (client_id, professional_id)
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'DOKE_VISIT_FORBIDDEN';
  end if;
  if v_status <> 'in_progress' then
    raise exception using errcode = '55000', message = 'DOKE_VISIT_ORDER_NOT_OPEN';
  end if;
end;
$$;
revoke all on function private.require_visit_order(uuid) from public, anon, authenticated;

create or replace function public.propose_order_visit(p_order_id uuid, p_starts_at timestamptz)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_visit_order(p_order_id);
  if p_starts_at is null or p_starts_at <= now() or p_starts_at > now() + interval '1 year' then
    raise exception using errcode = '22023', message = 'DOKE_VISIT_TIME_INVALID';
  end if;
  insert into public.order_visit_times (order_id, starts_at, proposed_by)
  values (p_order_id, p_starts_at, (select auth.uid()))
  on conflict (order_id) do update
    set starts_at = excluded.starts_at, proposed_by = excluded.proposed_by, accepted_at = null, updated_at = now();
end;
$$;

-- O horário vai junto para ninguém aceitar um que acabou de ser trocado.
create or replace function public.accept_order_visit(p_order_id uuid, p_starts_at timestamptz)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_visit_order(p_order_id);
  update public.order_visit_times set accepted_at = now(), updated_at = now()
  where order_id = p_order_id and starts_at = p_starts_at and starts_at > now()
    and proposed_by <> (select auth.uid()) and accepted_at is null;
  if not found then
    raise exception using errcode = '55000', message = 'DOKE_VISIT_CHANGED';
  end if;
end;
$$;

revoke all on function public.propose_order_visit(uuid, timestamptz) from public, anon;
revoke all on function public.accept_order_visit(uuid, timestamptz) from public, anon;
grant execute on function public.propose_order_visit(uuid, timestamptz) to authenticated;
grant execute on function public.accept_order_visit(uuid, timestamptz) to authenticated;
