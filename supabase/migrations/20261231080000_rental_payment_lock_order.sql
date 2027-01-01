-- Reversão: restaurar pay_rental_test de 20261230160000.
begin;

create or replace function public.pay_rental_test(p_id uuid, p_expected_cents integer, p_method text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_product public.products; v_product_id uuid; v_name text;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.assert_staging_finance_sandbox();
  if p_method is null or p_method not in ('pix', 'credit_card') then
    raise exception using errcode = '22023', message = 'DOKE_PAYMENT_METHOD_INVALID'; end if;
  -- A aprovação de novas datas trava o produto antes da reserva.
  select r.product_id into v_product_id from public.rental_requests r
   where r.id = p_id and r.renter_id = v_me and private.can_rent_out(v_me);
  if not found then raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_ALLOWED'; end if;
  select p.* into v_product from public.products p where p.id = v_product_id for share;
  select * into v_request from public.rental_requests r
   where r.id = p_id and r.renter_id = v_me and private.can_rent_out(v_me)
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_ALLOWED'; end if;
  -- Um segundo toque encontra o aluguel pago e não repete nada.
  if v_request.paid_at is not null then return; end if;
  if v_request.status <> 'accepted' or v_request.ends_on < v_today then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_CHANGED'; end if;
  if v_request.pay_by < now() then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_EXPIRED'; end if;
  if p_expected_cents is distinct from v_request.rent_cents + v_request.deposit_cents then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_CHANGED'; end if;
  if v_product.id is null or v_product.id is distinct from v_request.product_id
     or v_product.review_status <> 'approved' or v_product.paused
     or not private.can_rent_out(v_request.owner_id) then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_NOT_AVAILABLE'; end if;
  -- Pagar mantém as datas atuais: a proposta de mudança que houver é descartada.
  update public.rental_requests set paid_at = now(), payment_method = 'sandbox_' || p_method,
    new_starts_on = null, new_ends_on = null, new_rent_cents = null where id = p_id;
  select '@' || username into v_name from public.user_profiles where user_id = v_me and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.owner_id, v_me, 'rental_decision', 'system', 'Aluguel pago (teste)',
          coalesce(v_name, 'Um cliente') || ' pagou o aluguel. Nenhum valor real foi cobrado.',
          'pedidos.html?aba=vendas&tipo=alugueis', 'Ver pedido');
end $$;

commit;
