-- Aluguel: o problema passa a ter tipo, e cada lado só informa o que já poderia ter acontecido.
-- Dono: "não veio buscar" a partir do dia seguinte sem retirada; dano só depois da devolução ou do fim do prazo.
-- Quem alugou: não recebeu, defeito ou diferente enquanto está com o item ou antes de confirmar a retirada.
-- Permissões: as mesmas de antes (só as duas pessoas do aluguel; anon não executa).
-- Reversão: drop function public.open_rental_problem(uuid, text, text, integer, uuid); recriar a de 20261230190000;
--   alter table public.rental_requests drop column problem_kind.
begin;

alter table public.rental_requests add column problem_kind text
  check (problem_kind in ('no_show', 'not_received', 'defect', 'different', 'not_returned', 'damaged', 'missing', 'dirty', 'other'));

drop function public.open_rental_problem(uuid, text, integer, uuid);

create function public.open_rental_problem(p_id uuid, p_kind text, p_reason text, p_owner_cents integer, p_photo uuid default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_request public.rental_requests; v_owner boolean; v_reason text := btrim(coalesce(p_reason, ''));
  v_day date := (now() at time zone 'America/Sao_Paulo')::date; v_received boolean; v_claims boolean; v_allowed text[];
begin
  select * into v_request from public.rental_requests r
   where r.id = p_id and v_me in (r.renter_id, r.owner_id)
     and exists (select 1 from public.users u where u.id = v_me and u.status = 'active')
   for update;
  if not found then raise exception 'DOKE_RENTAL_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_request.paid_at is null or v_request.status <> 'accepted' or v_request.deposit_returned_at is not null
     or v_request.returned_at < now() - interval '48 hours'
     or v_request.starts_on > v_day then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  if v_request.problem_at is not null then
    raise exception 'DOKE_RENTAL_PROBLEM_OPEN' using errcode = 'P0001'; end if;
  v_owner := v_me = v_request.owner_id;
  v_received := v_request.received_at is not null;
  -- Cada lado só informa o que já poderia ter acontecido.
  v_allowed := case
    when v_owner and v_request.returned_at is not null then array['damaged', 'missing', 'dirty']
    when v_owner then
      case when not v_received and v_day > v_request.starts_on then array['no_show'] else '{}'::text[] end
      || case when v_day > v_request.ends_on then array['not_returned', 'damaged', 'missing', 'dirty'] else '{}'::text[] end
    when v_request.returned_at is not null then '{}'::text[]
    when not v_received then array['not_received', 'defect', 'different']
    when v_day <= v_request.ends_on then array['defect', 'different']
    else '{}'::text[] end;
  -- "Outro motivo" vale sempre que houver alguma opção.
  if p_kind is null or cardinality(v_allowed) = 0 or not (p_kind = 'other' or p_kind = any (v_allowed)) then
    raise exception 'DOKE_RENTAL_CHANGED' using errcode = 'P0001'; end if;
  if char_length(v_reason) not between 3 and 500 then
    raise exception 'DOKE_REASON_REQUIRED' using errcode = '22023'; end if;
  -- O dono só pede parte da caução quando já pode cobrar dano, seja qual for o motivo escolhido.
  v_claims := v_owner and p_kind <> 'no_show' and (v_request.returned_at is not null or v_day > v_request.ends_on);
  if v_claims and (p_owner_cents is null or p_owner_cents not between 1 and v_request.deposit_cents) then
    raise exception 'DOKE_RENTAL_AMOUNT' using errcode = '22023'; end if;
  if p_photo is not null and not exists (select 1 from storage.objects o
       where o.bucket_id = 'rental-photos' and o.name = v_me::text || '/' || p_photo::text) then
    raise exception 'DOKE_RENTAL_PHOTO_MISSING' using errcode = '22023'; end if;
  update public.rental_requests set problem_by = v_me, problem_at = now(), problem_reason = v_reason, problem_photo = p_photo, problem_kind = p_kind,
    -- Sem direito a cobrar (não veio buscar, por exemplo), a caução volta inteira e as diárias ficam com o dono.
    problem_owner_cents = case when v_claims then p_owner_cents when v_owner then 0 end where id = p_id;
  insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
  values (case when v_owner then v_request.renter_id else v_request.owner_id end, v_me, 'rental_decision', 'system',
          'Problema no aluguel: responda em 48h', left(v_request.item_name, 140),
          'pedidos.html?' || case when v_owner then '' else 'aba=vendas&' end || 'tipo=alugueis', 'Responder');
end $$;

revoke all on function public.open_rental_problem(uuid, text, text, integer, uuid) from public, anon;
grant execute on function public.open_rental_problem(uuid, text, text, integer, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
