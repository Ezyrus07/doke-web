-- Aluguel: informar um problema depois de pago. Quem abre é o dono (quanto da caução quer) ou quem alugou
-- (não recebeu ou veio com defeito: pede tudo de volta). A outra parte concorda ou não; sem acordo, ou sem
-- resposta em 48h, a equipe decide. Só registro de teste: nenhum valor é movimentado.
-- Permissões: a tabela segue sem escrita direta. Só as duas pessoas do aluguel abrem e respondem; só o
-- administrador (que não seja uma delas) lê a fila e decide. As fotos continuam privadas.
-- Reversão: drop function public.open_rental_problem(uuid, text, integer, uuid),
--   public.answer_rental_problem(uuid, boolean, text), public.list_rental_cases(),
--   public.decide_rental_case(uuid, integer, integer, text); recriar private.can_see_rental_photo,
--   rental_photos_upload, rental_photos_remove, private.is_closed_account_file, private.expire_rentals e
--   public.finish_rental como em 20261230180000; drop das colunas acrescentadas aqui.
begin;

alter table public.rental_requests
  add column problem_by uuid references public.users(id) on delete set null,
  add column problem_at timestamptz,
  add column problem_reason text check (char_length(problem_reason) between 3 and 500),
  add column problem_photo uuid,
  add column problem_owner_cents integer check (problem_owner_cents >= 0),
  add column problem_answer text check (char_length(problem_answer) between 3 and 500),
  add column team_requested_at timestamptz,
  add column team_decided_at timestamptz,
  add column team_decision_reason text,
  add column deposit_to_owner_cents integer check (deposit_to_owner_cents >= 0),
  add column rent_refund_cents integer check (rent_refund_cents >= 0);

-- Todos os caminhos de foto de um aluguel: retirada, devolução e problema.
create function private.rental_photo_paths(r public.rental_requests) returns text[]
language sql immutable set search_path = '' as $$
  select array[r.renter_id::text || '/' || r.pickup_photo::text, r.renter_id::text || '/' || r.return_photo::text,
               r.problem_by::text || '/' || r.problem_photo::text];
$$;
revoke all on function private.rental_photo_paths(public.rental_requests) from public, anon;
grant execute on function private.rental_photo_paths(public.rental_requests) to authenticated;

-- Veem as duas pessoas do aluguel; a equipe, só quando o caso chegou a ela.
create or replace function private.can_see_rental_photo(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.rental_requests r
    where p_name = any (private.rental_photo_paths(r))
      and ((select auth.uid()) in (r.owner_id, r.renter_id)
        or (r.team_requested_at is not null and exists (select 1 from public.users u
              where u.id = (select auth.uid()) and u.role = 'admin' and u.status = 'active'))));
$$;

-- O dono também envia foto, para o problema. O nome que já é prova não se reusa.
create function private.rental_photo_taken(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.rental_requests r where p_name = any (private.rental_photo_paths(r)));
$$;
revoke all on function private.rental_photo_taken(text) from public, anon;
grant execute on function private.rental_photo_taken(text) to authenticated;

drop policy rental_photos_upload on storage.objects;
create policy rental_photos_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'rental-photos'
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.rental_requests r
    where (select auth.uid()) in (r.renter_id, r.owner_id) and r.paid_at is not null and r.deposit_returned_at is null)
  and not private.rental_photo_taken(name)
);
drop policy rental_photos_remove on storage.objects;
create policy rental_photos_remove on storage.objects for delete to authenticated using (
  bucket_id = 'rental-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not private.rental_photo_taken(name)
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
    -- A foto de um aluguel é prova: não sai junto com a conta.
    and not (p_bucket = 'rental-photos' and private.rental_photo_taken(p_name));
$$;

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
  -- Problema aberto para o relógio da caução.
  for v_request in
    update public.rental_requests r set deposit_returned_at = now()
     where r.deposit_returned_at is null and r.problem_at is null and r.returned_at < now() - interval '48 hours'
       and (r.product_id = p_product_id or p_user_id in (r.renter_id, r.owner_id))
    returning r.*
  loop
    insert into public.notifications (user_id, type, category, title, body, target_url, action_label)
    values (v_request.renter_id, 'rental_decision', 'system', 'Caução devolvida (teste)', left(v_request.item_name, 140),
            'pedidos.html?tipo=alugueis', 'Ver pedido'),
           (v_request.owner_id, 'rental_decision', 'system', 'Caução devolvida (teste)', left(v_request.item_name, 140),
            'pedidos.html?aba=vendas&tipo=alugueis', 'Ver pedido');
  end loop;
  -- Problema sem resposta em 48h vai para a equipe.
  update public.rental_requests r set team_requested_at = now()
   where r.team_requested_at is null and r.deposit_returned_at is null and r.problem_at < now() - interval '48 hours'
     and (r.product_id = p_product_id or p_user_id in (r.renter_id, r.owner_id));
end $$;

create or replace function public.finish_rental(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests;
begin
  select * into v_request from public.rental_requests r
   where r.id = p_id and r.owner_id = v_me
     and exists (select 1 from public.users u where u.id = v_me and u.status = 'active')
   for update;
  if not found then raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_request.deposit_returned_at is not null then return; end if;
  if v_request.problem_at is not null then
    raise exception 'DOKE_RENTAL_PROBLEM_OPEN' using errcode = 'P0001'; end if;
  -- Só depois da devolução marcada; se ninguém marcou, dois dias depois do fim. Antes disso,
  -- encerrar tiraria de quem alugou a chance de dizer que não recebeu.
  if v_request.paid_at is null or v_request.status <> 'accepted'
     or (v_request.returned_at is null and v_request.ends_on + 2 >= (now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  update public.rental_requests set deposit_returned_at = now() where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.renter_id, v_me, 'rental_decision', 'system', 'Caução devolvida (teste)', left(v_request.item_name, 140),
          'pedidos.html?tipo=alugueis', 'Ver pedido');
end $$;

create function public.open_rental_problem(p_id uuid, p_reason text, p_owner_cents integer, p_photo uuid default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_owner boolean; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_request from public.rental_requests r
   where r.id = p_id and v_me in (r.renter_id, r.owner_id)
     and exists (select 1 from public.users u where u.id = v_me and u.status = 'active')
   for update;
  if not found then raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_request.paid_at is null or v_request.status <> 'accepted' or v_request.deposit_returned_at is not null
     or v_request.returned_at < now() - interval '48 hours'
     or v_request.starts_on > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  if v_request.problem_at is not null then
    raise exception 'DOKE_RENTAL_PROBLEM_OPEN' using errcode = 'P0001'; end if;
  if char_length(v_reason) not between 3 and 500 then
    raise exception 'DOKE_REASON_REQUIRED' using errcode = '22023'; end if;
  v_owner := v_me = v_request.owner_id;
  if v_owner and (p_owner_cents is null or p_owner_cents not between 1 and v_request.deposit_cents) then
    raise exception 'DOKE_RENTAL_AMOUNT' using errcode = '22023'; end if;
  if p_photo is not null and not exists (select 1 from storage.objects o
       where o.bucket_id = 'rental-photos' and o.name = v_me::text || '/' || p_photo::text) then
    raise exception 'DOKE_RENTAL_PHOTO_MISSING' using errcode = '22023'; end if;
  update public.rental_requests set problem_by = v_me, problem_at = now(), problem_reason = v_reason, problem_photo = p_photo,
    problem_owner_cents = case when v_owner then p_owner_cents end where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (case when v_owner then v_request.renter_id else v_request.owner_id end, v_me, 'rental_decision', 'system',
          'Problema no aluguel: responda em 48h', left(v_request.item_name, 140),
          'pedidos.html?' || case when v_owner then '' else 'aba=vendas&' end || 'tipo=alugueis', 'Responder');
end $$;

create function public.answer_rental_problem(p_id uuid, p_accept boolean, p_reason text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_request from public.rental_requests r
   where r.id = p_id and v_me in (r.renter_id, r.owner_id)
     and exists (select 1 from public.users u where u.id = v_me and u.status = 'active')
   for update;
  -- Quem abriu não responde a si mesmo.
  if not found or v_me = v_request.problem_by then raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_accept is null or v_request.problem_at is null or v_request.team_requested_at is not null
     or v_request.deposit_returned_at is not null then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  if p_accept then
    -- O dono pediu parte da caução; quem alugou pediu tudo de volta.
    update public.rental_requests set
      deposit_to_owner_cents = coalesce(v_request.problem_owner_cents, 0),
      rent_refund_cents = case when v_request.problem_by = v_request.renter_id then v_request.rent_cents else 0 end,
      deposit_returned_at = now() where id = p_id;
  else
    if char_length(v_reason) not between 3 and 500 then
      raise exception 'DOKE_REASON_REQUIRED' using errcode = '22023'; end if;
    update public.rental_requests set problem_answer = v_reason, team_requested_at = now() where id = p_id;
  end if;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (v_request.problem_by, v_me, 'rental_decision', 'system',
          case when p_accept then 'Concordaram com o problema' else 'Não concordaram: a equipe vai decidir' end,
          left(v_request.item_name, 140),
          'pedidos.html?' || case when v_request.problem_by = v_request.owner_id then 'aba=vendas&' else '' end || 'tipo=alugueis', 'Ver pedido');
end $$;

create function public.list_rental_cases()
returns table (rental_id uuid, item_name text, renter_username text, owner_username text, rent_cents integer,
  deposit_cents integer, opened_by_owner boolean, asked_cents integer, reason text, answer text, received boolean,
  returned boolean, requested_at timestamptz, photo_paths text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin' and u.status = 'active') then
    raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_ALLOWED';
  end if;
  return query
    select r.id, r.item_name::text, a.username::text, o.username::text, r.rent_cents, r.deposit_cents,
           r.problem_by = r.owner_id, r.problem_owner_cents, r.problem_reason, r.problem_answer,
           r.received_at is not null, r.returned_at is not null, r.team_requested_at,
           private.rental_photo_paths(r)
      from public.rental_requests r
      left join public.user_profiles a on a.user_id = r.renter_id
      left join public.user_profiles o on o.user_id = r.owner_id
     where r.team_requested_at is not null and r.team_decided_at is null and r.deposit_returned_at is null
       and auth.uid() not in (r.renter_id, r.owner_id)
     order by r.team_requested_at
     limit 50;
end $$;

create function public.decide_rental_case(p_id uuid, p_owner_cents integer, p_refund_cents integer, p_reason text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_request public.rental_requests; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not exists (select 1 from public.users u where u.id = v_actor and u.role = 'admin' and u.status = 'active') then
    raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_ALLOWED';
  end if;
  select * into v_request from public.rental_requests r where r.id = p_id for update;
  if v_request.id is null or v_actor in (v_request.renter_id, v_request.owner_id) then
    raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_ALLOWED';
  end if;
  if v_request.team_requested_at is null or v_request.team_decided_at is not null or v_request.deposit_returned_at is not null then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_CHANGED';
  end if;
  if p_owner_cents is null or p_owner_cents not between 0 and v_request.deposit_cents
     or p_refund_cents is null or p_refund_cents not between 0 and v_request.rent_cents then
    raise exception using errcode = '22023', message = 'DOKE_RENTAL_AMOUNT';
  end if;
  if char_length(v_reason) not between 3 and 500 then
    raise exception using errcode = '22023', message = 'DOKE_REASON_REQUIRED';
  end if;
  update public.rental_requests set team_decided_at = now(), team_decision_reason = v_reason,
    deposit_to_owner_cents = p_owner_cents, rent_refund_cents = p_refund_cents, deposit_returned_at = now() where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  select party.id, v_actor, 'rental_decision', 'system', 'A equipe decidiu o problema do aluguel', left('Motivo: ' || v_reason, 160), party.url, 'Ver pedido'
    from (values (v_request.renter_id, 'pedidos.html?tipo=alugueis'), (v_request.owner_id, 'pedidos.html?aba=vendas&tipo=alugueis')) party(id, url);
end $$;

revoke all on function public.open_rental_problem(uuid, text, integer, uuid), public.answer_rental_problem(uuid, boolean, text),
  public.list_rental_cases(), public.decide_rental_case(uuid, integer, integer, text) from public, anon;
grant execute on function public.open_rental_problem(uuid, text, integer, uuid), public.answer_rental_problem(uuid, boolean, text),
  public.list_rental_cases(), public.decide_rental_case(uuid, integer, integer, text) to authenticated;

notify pgrst, 'reload schema';
commit;
