-- "Remover da minha lista": cada participante esconde, só para si, um pedido cancelado.
-- O pedido não muda e a outra pessoa continua vendo. Não há como apagar ou alterar o registro pelo app.

create table public.order_list_removals (
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  removed_at timestamptz not null default now(),
  primary key (user_id, order_id)
);

alter table public.order_list_removals enable row level security;

revoke all on public.order_list_removals from public, anon, authenticated;
grant select, insert on public.order_list_removals to authenticated;

create policy "order_list_removals_owner_select"
on public.order_list_removals for select
to authenticated
using (user_id = auth.uid());

create policy "order_list_removals_owner_insert"
on public.order_list_removals for insert
to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.orders o
    where o.id = order_id
      and o.status = 'cancelled'
      and auth.uid() in (o.client_id, o.professional_id)
  )
);
