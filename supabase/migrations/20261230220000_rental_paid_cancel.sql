-- Aluguel pago pode ser cancelado até a véspera da retirada, por qualquer um dos dois; quem alugou recebe
-- tudo de volta (registro de teste, nada é movimentado). Do dia da retirada em diante vale "informar um problema".
-- Permissões: as mesmas de antes (só as duas pessoas do aluguel).
-- Reversão: recriar public.cancel_rental como em 20261230160000.
begin;

create or replace function public.cancel_rental(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into v_request from public.rental_requests r where r.id = p_id for update;
  if v_request.id is null or v_me is null or v_me not in (v_request.renter_id, v_request.owner_id)
     or not exists (select 1 from public.users u where u.id = v_me and u.status = 'active') then
    raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  -- Pedido sem resposta: quem pediu cancela; o dono recusa. Aceito: antes do dia da retirada.
  if not ((v_request.status = 'requested' and v_me = v_request.renter_id)
       or (v_request.status = 'accepted' and v_request.starts_on > v_today
           and v_request.received_at is null and v_request.deposit_returned_at is null)) then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  update public.rental_requests set status = 'cancelled', cancelled_by = v_me, decided_at = now(),
    deposit_returned_at = case when paid_at is not null then now() end,
    deposit_to_owner_cents = case when paid_at is not null then 0 end,
    rent_refund_cents = case when paid_at is not null then rent_cents end
    where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  select person, v_me, 'rental_decision', 'system',
         case when v_request.paid_at is not null then 'Aluguel cancelado: valor devolvido' else 'Aluguel cancelado' end,
         left(v_request.item_name, 140),
         case when person = v_request.owner_id then 'pedidos.html?aba=vendas&tipo=alugueis' else 'pedidos.html?tipo=alugueis' end, 'Ver pedido'
    from (select case when v_me = v_request.renter_id then v_request.owner_id else v_request.renter_id end as person
          -- Com dinheiro envolvido, quem alugou é avisado mesmo quando foi quem cancelou.
          union select v_request.renter_id where v_request.paid_at is not null) people;
end $$;

notify pgrst, 'reload schema';
commit;
