-- A linha do produto é a autoridade da versão e da transição de moderação.
-- RLS e grants de tabela continuam sem permitir alteração direta de review_status.
-- A RPC preserva a assinatura e exige moderador ativo; anon não pode executá-la.
begin;

create function private.product_advance_version() returns trigger
language plpgsql set search_path = ''
as $$
begin
  -- now() pode ser anterior à última escrita de uma transação concorrente.
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end $$;
revoke all on function private.product_advance_version() from public, anon, authenticated;

-- Gatilhos de mesma fase rodam em ordem de nome, após products_text_changed.
create trigger products_version_changed before update on public.products
  for each row execute function private.product_advance_version();

create or replace function public.review_product(
  p_id uuid, p_decision text, p_reason text default null, p_seen timestamptz default null
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_p public.products;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_expected_status text;
begin
  if not public.can_review_products() then raise exception 'DOKE_PRODUCT_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_decision is null or p_decision not in ('approved', 'changes_requested', 'rejected', 'removed') then
    raise exception 'DOKE_PRODUCT_DECISION_INVALID' using errcode = '22023';
  end if;
  if p_decision = 'approved' then v_reason := null;
  elsif char_length(coalesce(v_reason, '')) not between 10 and 500 then
    raise exception 'DOKE_PRODUCT_REASON_REQUIRED' using errcode = '22023';
  end if;

  select * into v_p from public.products where id = p_id for no key update;
  if not found then raise exception 'DOKE_PRODUCT_NOT_FOUND' using errcode = 'P0002'; end if;
  if p_seen is null or v_p.updated_at is distinct from p_seen then
    raise exception 'DOKE_PRODUCT_CHANGED' using errcode = 'P0001';
  end if;

  v_expected_status := case when p_decision = 'removed' then 'approved' else 'pending' end;
  if v_p.review_status <> v_expected_status then
    raise exception 'DOKE_PRODUCT_REVIEW_STATE' using errcode = 'P0001';
  end if;
  if p_decision = 'approved' and (
    not exists (select 1 from public.product_media where product_id = p_id)
    or not exists (select 1 from public.product_variants where product_id = p_id)
  ) then
    raise exception 'DOKE_PRODUCT_INCOMPLETE' using errcode = 'P0001';
  end if;

  update public.products set review_status = p_decision, review_reason = v_reason, reviewed_at = now(), reviewed_by = auth.uid()
   where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_p.seller_id, auth.uid(), 'product_review', 'system',
          case p_decision when 'approved' then 'Produto aprovado' when 'changes_requested' then 'Seu produto precisa de ajustes'
            when 'rejected' then 'Produto recusado' else 'Produto retirado' end,
          '"' || v_p.name || case when p_decision = 'approved' then '" já aparece na loja.' else '": ' || v_reason end,
          case when p_decision in ('changes_requested', 'rejected') then 'vender-produto.html?produto=' || v_p.id
            else 'perfil-profissional.html' end,
          case when p_decision in ('changes_requested', 'rejected') then 'Ajustar produto' else 'Ver produtos' end);
end $$;
revoke all on function public.review_product(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.review_product(uuid, text, text, timestamptz) to authenticated;

commit;
