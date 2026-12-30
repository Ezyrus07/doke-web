-- Aluguel: o dono avalia quem alugou e usou o item, ou ficou com ele sem devolver. A nota não é pública: só o dono que tem um pedido
-- dessa pessoa a enxerga, para decidir se aceita.
-- Permissões: a tabela não tem acesso direto (RLS sem política). Escrita só por rate_renter (o dono daquele
-- aluguel, uma vez, se o item saiu e voltou, ou se a reclamação de não devolução terminou a favor
-- dele). Leitura só por list_rental_renter_ratings, que responde
-- apenas sobre aluguéis em que quem chama é o dono. Visitante não executa nenhuma das duas.
-- Reversão: drop function public.rate_renter(uuid, integer, text), public.list_rental_renter_ratings(uuid[]);
--   drop table public.rental_renter_reviews; drop function private.rental_was_kept(public.rental_requests).
begin;

create table public.rental_renter_reviews (
  rental_id uuid primary key references public.rental_requests(id) on delete cascade,
  owner_id uuid not null references public.users(id) on delete cascade,
  renter_id uuid not null references public.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (char_length(comment) <= 500),
  created_at timestamptz not null default now()
);
create index rental_renter_reviews_renter on public.rental_renter_reviews (renter_id, created_at desc);
alter table public.rental_renter_reviews enable row level security;
revoke all on table public.rental_renter_reviews from public, anon, authenticated;

-- Não devolvido: só vale depois de resolvido. A reclamação em aberto, ou recusada pela equipe, não dá nota.
-- Vale o acordo entre os dois, ou a decisão da equipe que deu parte da caução ao dono.
create function private.rental_was_kept(r public.rental_requests) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(r.paid_at is not null and coalesce(r.rent_refund_cents, 0) < r.rent_cents
    and r.returned_at is null and r.problem_kind = 'not_returned' and r.deposit_returned_at is not null
    and (r.deposit_to_owner_cents > 0 or r.team_decided_at is null), false);
$$;
revoke all on function private.rental_was_kept(public.rental_requests) from public, anon, authenticated;

create function public.rate_renter(p_rental_id uuid, p_rating integer, p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_request public.rental_requests;
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select * into v_request from public.rental_requests r
   where r.id = p_rental_id and r.owner_id = v_actor
     and exists (select 1 from public.users where id = v_actor and status = 'active')
   for update;
  if not found or private.is_suspended(v_actor) then
    raise exception using errcode = '42501', message = 'DOKE_RENTAL_NOT_ALLOWED'; end if;
  if not (private.rental_was_used(v_request) or private.rental_was_kept(v_request)) then
    raise exception using errcode = 'P0001', message = 'DOKE_RENTAL_NOT_USED'; end if;
  if p_rating is null or p_rating not between 1 and 5 or char_length(coalesce(v_comment, '')) > 500 then
    raise exception using errcode = '22023', message = 'DOKE_REVIEW_INVALID'; end if;
  insert into public.rental_renter_reviews (rental_id, owner_id, renter_id, rating, comment)
  values (v_request.id, v_actor, v_request.renter_id, p_rating, v_comment)
  on conflict (rental_id) do nothing;
  if not found then raise exception using errcode = 'P0001', message = 'DOKE_REVIEW_EXISTS'; end if;
end $$;
revoke all on function public.rate_renter(uuid, integer, text) from public, anon;
grant execute on function public.rate_renter(uuid, integer, text) to authenticated;

create function public.list_rental_renter_ratings(p_rental_ids uuid[])
returns table (rental_id uuid, my_rating integer, average numeric, total integer, last_comment text)
language sql stable security definer set search_path = '' as $$
  select r.id,
    (select v.rating::integer from public.rental_renter_reviews v where v.rental_id = r.id),
    (select round(avg(v.rating), 1) from public.rental_renter_reviews v where v.renter_id = r.renter_id),
    (select count(*)::integer from public.rental_renter_reviews v where v.renter_id = r.renter_id),
    (select v.comment from public.rental_renter_reviews v
      where v.renter_id = r.renter_id and v.comment is not null order by v.created_at desc limit 1)
  from public.rental_requests r
  where r.owner_id = auth.uid() and r.id = any (p_rental_ids);
$$;
revoke all on function public.list_rental_renter_ratings(uuid[]) from public, anon;
grant execute on function public.list_rental_renter_ratings(uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
