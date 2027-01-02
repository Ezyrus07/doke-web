-- Uma foto por pedido elegível, no caminho comprador/pedido. Os caminhos das
-- provas já anexadas continuam válidos. Reverta restaurando as duas políticas
-- de 20261229998000 e a versão anterior de request_product_refund.
begin;

alter policy product_problem_files_upload on storage.objects
  with check (
    bucket_id = 'product-problem-media'
    and exists (
      select 1 from public.product_orders o
      join public.users u on u.id = o.buyer_id and u.status = 'active'
      where o.buyer_id = (select auth.uid())
        and storage.objects.name = o.buyer_id::text || '/' || o.id::text
        and o.status = 'paid' and o.refund_requested_at is null
        and (o.received_at is null or o.received_at >= now() - interval '7 days')
    )
  );

create function private.can_remove_product_problem_draft(p_name text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null or split_part(p_name, '/', 1) is distinct from v_actor::text then
    return false;
  end if;
  -- Serializa a remoção do rascunho com o vínculo da prova ao pedido.
  perform 1 from public.product_orders o
   where o.buyer_id = v_actor and p_name = v_actor::text || '/' || o.id::text
   for update;
  return not private.problem_photo_taken(p_name);
end $$;

revoke all on function private.can_remove_product_problem_draft(text) from public, anon, authenticated;
grant execute on function private.can_remove_product_problem_draft(text) to authenticated;

alter policy product_problem_files_remove on storage.objects
  using (bucket_id = 'product-problem-media' and private.can_remove_product_problem_draft(name));

create or replace function public.request_product_refund(p_order_id uuid, p_reason text, p_photo uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.product_orders; v_reason text := btrim(coalesce(p_reason, '')); v_name text;
begin
  select * into v_order from public.product_orders
   where id = p_order_id and buyer_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_ORDER_NOT_AVAILABLE'; end if;
  if char_length(v_reason) not between 3 and 500 then raise exception using errcode = '22023', message = 'DOKE_REASON_REQUIRED'; end if;
  if v_order.status <> 'paid' or v_order.refund_requested_at is not null
     or v_order.received_at < now() - interval '7 days' then
    raise exception using errcode = 'P0001', message = 'DOKE_REFUND_NOT_AVAILABLE';
  end if;
  if p_photo is not null and (p_photo <> v_order.id or not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'product-problem-media' and o.name = v_actor::text || '/' || v_order.id::text
  )) then
    raise exception using errcode = '22023', message = 'DOKE_PROBLEM_PHOTO_MISSING';
  end if;
  update public.product_orders set problem_photo = p_photo, refund_requested_at = now(), refund_reason = v_reason, updated_at = now() where id = v_order.id;
  select '@' || username into v_name from public.user_profiles where user_id = v_actor and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_order.seller_id, v_actor, 'product_order', 'system', 'Problema no pedido',
          coalesce(v_name, 'Um cliente') || ' informou um problema em um pedido.',
          'produtos.html?ver=pedidos&aba=vendas', 'Responder');
end $$;

commit;
