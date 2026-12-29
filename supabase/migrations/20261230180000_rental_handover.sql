-- Aluguel: retirada, devolução e a caução voltando, com uma foto opcional em cada ponta.
-- Só registro de teste: nenhum valor é movimentado.
-- A caução volta quando o dono confirma, ou sozinha 48h depois de quem alugou marcar a devolução.
-- Permissões: a tabela segue sem escrita direta. Só quem aluga marca retirada e devolução e envia foto;
-- só o dono encerra. As fotos são privadas: veem quem enviou e o dono daquele aluguel.
-- Reversão: drop function public.receive_rental(uuid, uuid), public.return_rental(uuid, uuid), public.finish_rental(uuid);
--   drop das políticas rental_photos_*, private.can_see_rental_photo(text) e do bucket rental-photos;
--   recriar private.expire_rentals como em 20261230160000 e private.is_closed_account_file como em 20261229998000;
--   alter table public.rental_requests drop column received_at, drop column returned_at,
--   drop column deposit_returned_at, drop column pickup_photo, drop column return_photo.
begin;

alter table public.rental_requests
  add column received_at timestamptz,
  add column returned_at timestamptz,
  add column deposit_returned_at timestamptz,
  add column pickup_photo uuid,
  add column return_photo uuid;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rental-photos', 'rental-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create function private.can_see_rental_photo(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.rental_requests r
    where r.owner_id = (select auth.uid())
      and p_name in (r.renter_id::text || '/' || r.pickup_photo::text, r.renter_id::text || '/' || r.return_photo::text));
$$;
revoke all on function private.can_see_rental_photo(text) from public, anon;
grant execute on function private.can_see_rental_photo(text) to authenticated;

-- Sem política de troca: a foto enviada não pode ser substituída.
create policy rental_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'rental-photos'
  and ((storage.foldername(name))[1] = (select auth.uid())::text or private.can_see_rental_photo(name))
);
create policy rental_photos_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'rental-photos'
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.rental_requests r
    where r.renter_id = (select auth.uid()) and r.paid_at is not null and r.deposit_returned_at is null)
  -- Nome que já é prova não se reusa.
  and not exists (select 1 from public.rental_requests r
    where storage.objects.name in (r.renter_id::text || '/' || r.pickup_photo::text, r.renter_id::text || '/' || r.return_photo::text))
);
create policy rental_photos_remove on storage.objects for delete to authenticated using (
  bucket_id = 'rental-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not exists (select 1 from public.rental_requests r
    where storage.objects.name in (r.renter_id::text || '/' || r.pickup_photo::text, r.renter_id::text || '/' || r.return_photo::text))
);

create or replace function private.is_closed_account_file(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_bucket in ('profile-media', 'service-media', 'professional-portfolio',
      'professional-certificates', 'professional-verification-media', 'product-review-media', 'product-problem-media', 'rental-photos')
    and (
      split_part(p_name, '/', 1) = (select auth.uid())::text
      or (split_part(p_name, '/', 1) in ('pending', 'locked') and split_part(p_name, '/', 2) = (select auth.uid())::text)
    )
    and exists (select 1 from public.users u where u.id = (select auth.uid()) and u.status = 'deleted')
    -- A foto de um aluguel é prova para o dono: não sai junto com a conta.
    and not (p_bucket = 'rental-photos' and exists (select 1 from public.rental_requests r
      where p_name in (r.renter_id::text || '/' || r.pickup_photo::text, r.renter_id::text || '/' || r.return_photo::text)));
$$;

-- O que venceu: aceito sem pagar é cancelado; devolvido há 48h sem resposta tem a caução liberada.
create or replace function private.expire_rentals(p_product_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_request public.rental_requests;
begin
  for v_request in
    update public.rental_requests r set status = 'cancelled', decided_at = now()
     where r.status = 'accepted' and r.paid_at is null and r.pay_by < now()
       and (r.product_id = p_product_id or p_user_id in (r.renter_id, r.owner_id))
    returning r.*
  loop
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    select person, 'rental_decision', 'system', 'Aluguel cancelado por falta de pagamento', left(v_request.item_name, 140),
           coalesce('produto.html?id=' || v_request.product_id || '#aluguel', 'produtos.html'), 'Ver item'
      from unnest(array[v_request.renter_id, v_request.owner_id]) as person;
  end loop;
  for v_request in
    update public.rental_requests r set deposit_returned_at = now()
     where r.deposit_returned_at is null and r.returned_at < now() - interval '48 hours'
       and (r.product_id = p_product_id or p_user_id in (r.renter_id, r.owner_id))
    returning r.*
  loop
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    values (v_request.renter_id, 'rental_decision', 'system', 'Caução devolvida (teste)', left(v_request.item_name, 140),
            'pedidos.html?tipo=alugueis', 'Ver pedido'),
           (v_request.owner_id, 'rental_decision', 'system', 'Caução devolvida (teste)', left(v_request.item_name, 140),
            'pedidos.html?aba=vendas&tipo=alugueis', 'Ver pedido');
  end loop;
end $$;

create function public.receive_rental(p_id uuid, p_photo uuid default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests;
begin
  select * into v_request from public.rental_requests r
   where r.id = p_id and r.renter_id = v_me
     and exists (select 1 from public.users u where u.id = v_me and u.status = 'active')
   for update;
  if not found then raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  -- Um segundo toque não repete nada.
  if v_request.received_at is not null then return; end if;
  if v_request.paid_at is null or v_request.status <> 'accepted' or v_request.deposit_returned_at is not null
     or v_request.starts_on > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  if p_photo is not null and not exists (select 1 from storage.objects o
       where o.bucket_id = 'rental-photos' and o.name = v_me::text || '/' || p_photo::text) then
    raise exception 'DOKE_RENTAL_PHOTO_MISSING' using errcode = '22023'; end if;
  update public.rental_requests set received_at = now(), pickup_photo = p_photo where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.owner_id, v_me, 'rental_decision', 'system', 'Item retirado', left(v_request.item_name, 140),
          'pedidos.html?aba=vendas&tipo=alugueis', 'Ver pedido');
end $$;

create function public.return_rental(p_id uuid, p_photo uuid default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests;
begin
  select * into v_request from public.rental_requests r
   where r.id = p_id and r.renter_id = v_me
     and exists (select 1 from public.users u where u.id = v_me and u.status = 'active')
   for update;
  if not found then raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_request.returned_at is not null then return; end if;
  if v_request.received_at is null or v_request.deposit_returned_at is not null then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  if p_photo is not null and not exists (select 1 from storage.objects o
       where o.bucket_id = 'rental-photos' and o.name = v_me::text || '/' || p_photo::text) then
    raise exception 'DOKE_RENTAL_PHOTO_MISSING' using errcode = '22023'; end if;
  update public.rental_requests set returned_at = now(), return_photo = p_photo where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.owner_id, v_me, 'rental_decision', 'system', 'Item devolvido: confira',
          left(v_request.item_name, 140), 'pedidos.html?aba=vendas&tipo=alugueis', 'Conferir');
end $$;

create function public.finish_rental(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests;
begin
  select * into v_request from public.rental_requests r
   where r.id = p_id and r.owner_id = v_me
     and exists (select 1 from public.users u where u.id = v_me and u.status = 'active')
   for update;
  if not found then raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_request.deposit_returned_at is not null then return; end if;
  if v_request.paid_at is null or v_request.status <> 'accepted'
     or v_request.starts_on > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  update public.rental_requests set deposit_returned_at = now() where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.renter_id, v_me, 'rental_decision', 'system', 'Caução devolvida (teste)', left(v_request.item_name, 140),
          'pedidos.html?tipo=alugueis', 'Ver pedido');
end $$;

revoke all on function public.receive_rental(uuid, uuid), public.return_rental(uuid, uuid), public.finish_rental(uuid) from public, anon;
grant execute on function public.receive_rental(uuid, uuid), public.return_rental(uuid, uuid), public.finish_rental(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
