-- A equipe só pode consultar provas enquanto o caso estiver na fila de reembolsos.
-- Reversão: restaurar as duas funções de 20261229998000 e 20261229999000.
begin;

create or replace function private.can_see_problem_photo(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.product_orders o
    where p_name = o.buyer_id::text || '/' || o.problem_photo::text
      and (
        o.seller_id = (select auth.uid())
        or (
          o.status = 'paid' and o.team_requested_at is not null and o.team_decided_at is null
          and exists (select 1 from public.users u
            where u.id = (select auth.uid()) and u.role = 'admin' and u.status = 'active')
        )
      )
  );
$$;

create or replace function public.list_product_order_messages(p_order_id uuid)
returns table (body text, author_username text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.product_orders o
    join public.users u on u.id = auth.uid() and u.role = 'admin' and u.status = 'active'
    where o.id = p_order_id and o.status = 'paid'
      and o.team_requested_at is not null and o.team_decided_at is null
  ) then
    raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE';
  end if;
  return query
    select case when m.status = 'removed' then 'Mensagem apagada' else coalesce(nullif(m.body, ''), 'Anexo') end,
           p.username::text, m.created_at
      from public.product_orders o
      join public.messages m on m.conversation_id = o.conversation_id
      left join public.user_profiles p on p.user_id = m.sender_id
     where o.id = p_order_id
     order by m.created_at
     limit 200;
end $$;

commit;
