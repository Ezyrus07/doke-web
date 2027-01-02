-- Kontrat — Produtos: desconto e revisão com motivo (pedir ajustes, recusar, reenviar).
-- Reversão: recriar review_product(uuid, text) como em 20261228100000; drop function public.resubmit_product(uuid);
--           alter table public.products drop column discount_percent, drop column review_reason;
--           voltar os produtos 'changes_requested' para 'rejected' e recriar a restrição de review_status sem esse valor.
begin;

alter table public.products
  add column discount_percent smallint not null default 0 check (discount_percent between 0 and 90),
  add column review_reason text check (review_reason is null or char_length(review_reason) <= 500);

alter table public.products drop constraint products_review_status_check;
alter table public.products add constraint products_review_status_check
  check (review_status in ('pending', 'approved', 'changes_requested', 'rejected', 'removed'));

-- O motivo só se grava pela revisão. Produto aprovado não guarda motivo, então visitante nunca lê um.
grant select (discount_percent, review_reason) on public.products to anon, authenticated;
grant insert (discount_percent), update (discount_percent) on public.products to authenticated;

drop function public.review_product(uuid, text);
create function public.review_product(p_id uuid, p_decision text, p_reason text default null) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_p public.products;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.can_review_products() then raise exception 'DOKE_PRODUCT_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_decision not in ('approved', 'changes_requested', 'rejected', 'removed') then
    raise exception 'DOKE_PRODUCT_DECISION_INVALID' using errcode = '22023';
  end if;
  if p_decision = 'approved' then v_reason := null;
  elsif char_length(coalesce(v_reason, '')) not between 10 and 500 then
    raise exception 'DOKE_PRODUCT_REASON_REQUIRED' using errcode = '22023';
  end if;
  update public.products set review_status = p_decision, review_reason = v_reason, reviewed_at = now(), reviewed_by = auth.uid()
   where id = p_id returning * into v_p;
  if not found then raise exception 'DOKE_PRODUCT_NOT_FOUND' using errcode = 'P0002'; end if;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_p.seller_id, auth.uid(), 'product_review', 'system',
          case p_decision when 'approved' then 'Produto aprovado' when 'changes_requested' then 'Seu produto precisa de ajustes'
            when 'rejected' then 'Produto recusado' else 'Produto retirado' end,
          '"' || v_p.name || case p_decision when 'approved' then '" já aparece na loja.' else '": ' || v_reason end,
          case when p_decision in ('changes_requested', 'rejected') then 'vender-produto.html?produto=' || v_p.id
            else 'perfil-profissional.html' end,
          case when p_decision in ('changes_requested', 'rejected') then 'Ajustar produto' else 'Ver produtos' end);
end $$;
revoke all on function public.review_product(uuid, text, text) from public, anon;
grant execute on function public.review_product(uuid, text, text) to authenticated;

-- Quem vende corrige e manda de volta para a fila. Já em análise: não faz nada.
create function public.resubmit_product(p_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not public.can_sell_products(auth.uid())
     or not exists (select 1 from public.products where id = p_id and seller_id = auth.uid() and review_status <> 'removed') then
    raise exception 'DOKE_PRODUCT_NOT_ALLOWED' using errcode = '42501';
  end if;
  update public.products set review_status = 'pending', updated_at = now()
   where id = p_id and review_status in ('changes_requested', 'rejected');
end $$;
revoke all on function public.resubmit_product(uuid) from public, anon;
grant execute on function public.resubmit_product(uuid) to authenticated;

commit;
