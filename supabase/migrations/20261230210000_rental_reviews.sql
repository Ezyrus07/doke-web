-- Aluguel: quem alugou e usou avalia o item (mesma tabela e mesma tela das avaliações de produto),
-- o anúncio conta quantas vezes ele saiu e nasce o lembrete "Conte como foi".
-- Permissões: a escrita é só pela função; só quem alugou avalia, uma vez. A leitura pública da avaliação
-- continua sem expor o aluguel. A contagem é um número, sem pessoas nem datas.
-- Reversão: drop function public.rate_rental(uuid, integer, text, uuid[]), public.list_my_rental_reviews(uuid[]),
--   public.rental_times(uuid); drop trigger rental_review_reminder on public.rental_requests;
--   drop trigger rental_review_done on public.product_reviews; recriar product_review_files_upload
--   (20261229970000); delete das avaliações de aluguel; alter table public.product_reviews drop column rental_id,
--   alter column order_id set not null.
begin;

alter table public.product_reviews
  alter column order_id drop not null,
  add column rental_id uuid unique references public.rental_requests(id) on delete cascade,
  add constraint product_reviews_one_origin check (num_nonnulls(order_id, rental_id) = 1);

-- O item saiu e voltou, e o valor não foi todo devolvido. Sem a devolução marcada, só conta o
-- encerramento limpo: caução resolvida por um problema não prova que o item voltou.
create function private.rental_was_used(r public.rental_requests) returns boolean
language sql immutable set search_path = '' as $$
  select r.paid_at is not null and coalesce(r.rent_refund_cents, 0) < r.rent_cents
    and (r.returned_at is not null or (r.deposit_returned_at is not null and r.received_at is not null and r.problem_at is null));
$$;
revoke all on function private.rental_was_used(public.rental_requests) from public, anon;
grant execute on function private.rental_was_used(public.rental_requests) to authenticated;

create function public.rental_times(p_product_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.rental_requests r where r.product_id = p_product_id and private.rental_was_used(r);
$$;
revoke all on function public.rental_times(uuid) from public;
grant execute on function public.rental_times(uuid) to anon, authenticated;

create function public.rate_rental(p_rental_id uuid, p_rating integer, p_comment text, p_photos uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_request public.rental_requests;
  v_photos uuid[] := coalesce(p_photos, '{}');
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_name text;
begin
  select * into v_request from public.rental_requests r
   where r.id = p_rental_id and r.renter_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found then raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_ALLOWED'; end if;
  if v_request.product_id is null or not private.rental_was_used(v_request) then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_NOT_USED'; end if;
  if p_rating is null or p_rating not between 1 and 5 or char_length(coalesce(v_comment, '')) > 1000 or cardinality(v_photos) > 3 then
    raise exception using errcode = '22023', message = 'DOKE_REVIEW_INVALID'; end if;
  if exists (select 1 from unnest(v_photos) photo where not exists (select 1 from storage.objects o
      where o.bucket_id = 'product-review-media' and o.name = v_actor::text || '/' || photo::text)) then
    raise exception using errcode = '22023', message = 'DOKE_REVIEW_PHOTO_MISSING'; end if;
  insert into public.product_reviews (rental_id, product_id, reviewer_id, rating, comment, photos)
  values (v_request.id, v_request.product_id, v_actor, p_rating, v_comment, v_photos)
  on conflict (rental_id) do nothing;
  if not found then raise exception using errcode = 'P0001', message = 'DOKE_REVIEW_EXISTS'; end if;
  select '@' || username into v_name from public.user_profiles where user_id = v_actor and username <> '';
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.owner_id, v_actor, 'rental_decision', 'system', 'Nova avaliação',
          coalesce(v_name, 'Um cliente') || ' avaliou seu item com ' || p_rating || ' de 5.',
          'produto.html?id=' || v_request.product_id, 'Ver avaliação');
end $$;
revoke all on function public.rate_rental(uuid, integer, text, uuid[]) from public, anon;
grant execute on function public.rate_rental(uuid, integer, text, uuid[]) to authenticated;

-- A ligação com o aluguel é privada: cada pessoa só recebe as próprias notas.
create function public.list_my_rental_reviews(p_rental_ids uuid[])
returns table (rental_id uuid, rating integer)
language sql stable security definer set search_path = '' as $$
  select r.rental_id, r.rating from public.product_reviews r
   where r.reviewer_id = auth.uid() and r.rental_id = any (p_rental_ids);
$$;
revoke all on function public.list_my_rental_reviews(uuid[]) from public, anon;
grant execute on function public.list_my_rental_reviews(uuid[]) to authenticated;

create function private.can_send_rental_review_photo()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rental_requests r
    where r.renter_id = (select auth.uid()) and private.rental_was_used(r));
$$;
revoke all on function private.can_send_rental_review_photo() from public, anon;
grant execute on function private.can_send_rental_review_photo() to authenticated;

drop policy product_review_files_upload on storage.objects;
create policy product_review_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'product-review-media'
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (exists (select 1 from public.product_orders o where o.buyer_id = (select auth.uid()) and o.received_at is not null)
    or private.can_send_rental_review_photo())
);

create function private.rental_review_reminder() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_key text := 'review_reminder:aluguel:' || new.id;
begin
  if not private.rental_was_used(new) or exists (select 1 from public.product_reviews r where r.rental_id = new.id)
     or exists (select 1 from public.notifications n where n.user_id = new.renter_id and n.event_key = v_key) then
    return new;
  end if;
  insert into public.notifications (user_id, type, category, title, body, event_key, target_url, action_label)
  values (new.renter_id, 'review_reminder', 'system', 'Conte como foi', 'Item devolvido. Sua nota ajuda outras pessoas a escolher.',
          v_key, 'pedidos.html?tipo=alugueis&avaliar_aluguel=' || new.id, 'Avaliar');
  return new;
end $$;
create function private.rental_review_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set read_at = now()
   where user_id = new.reviewer_id and read_at is null and event_key = 'review_reminder:aluguel:' || new.rental_id;
  return new;
end $$;
revoke all on function private.rental_review_reminder(), private.rental_review_done() from public, anon, authenticated;

create trigger rental_review_reminder after update of returned_at, deposit_returned_at on public.rental_requests
  for each row execute function private.rental_review_reminder();
create trigger rental_review_done after insert on public.product_reviews
  for each row when (new.rental_id is not null) execute function private.rental_review_done();

notify pgrst, 'reload schema';
commit;
