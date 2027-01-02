-- Kontrat — comunidades de condomínio: "Indicados pelos vizinhos".
-- O cliente escolhe indicar, depois de avaliar. Os vizinhos veem o profissional e quantos o indicaram, nunca quem.
-- Reversão: drop function public.recommendable_communities(), public.recommend_to_neighbors(uuid, uuid),
-- public.list_community_recommendations(uuid), public.remove_my_recommendation(uuid, uuid); drop table public.community_recommendations.
begin;

create table public.community_recommendations (
  community_id uuid not null references public.communities(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (community_id, order_id)
);
alter table public.community_recommendations enable row level security;
revoke all on table public.community_recommendations from anon, authenticated;

-- Condomínios de quem chama.
create function public.recommendable_communities() returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.name::text from public.communities c
    join public.community_members m on m.community_id = c.id and m.user_id = auth.uid()
   where c.category = 'condominios'
   order by c.name limit 10
$$;

-- Só o cliente do pedido, com avaliação publicada e não anônima, num condomínio do qual é membro.
create function public.recommend_to_neighbors(p_order_id uuid, p_community_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not exists (select 1 from public.recommendable_communities() r where r.id = p_community_id)
     or not exists (
       select 1 from public.orders o
         join public.reviews v on v.order_id = o.id and v.reviewer_id = o.client_id and v.reviewed_user_id = o.professional_id
        where o.id = p_order_id and o.client_id = uid and v.status = 'published' and not v.anonymous)
  then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  insert into public.community_recommendations (community_id, order_id) values (p_community_id, p_order_id)
  on conflict do nothing;
end $$;

create function public.list_community_recommendations(p_community_id uuid)
returns table (professional_id uuid, name text, username text, avatar_url text, category text, rating numeric, neighbors bigint, by_me boolean)
language sql stable security definer set search_path = ''
as $$
  with picked as (
    select o.professional_id, o.client_id, o.service_id, r.created_at
      from public.community_recommendations r
      join public.orders o on o.id = r.order_id
      join public.reviews v on v.order_id = o.id and v.reviewer_id = o.client_id and v.reviewed_user_id = o.professional_id
      join public.users u on u.id = o.professional_id and u.status = 'active'
     where r.community_id = p_community_id and v.status = 'published' and not v.anonymous
       and exists (select 1 from public.community_members m where m.community_id = p_community_id and m.user_id = auth.uid())
  )
  select p.professional_id, profile.display_name, profile.username, profile.avatar_url,
         (select category.name from picked x
            join public.services s on s.id = x.service_id
            join public.service_categories category on category.id = s.category_id
           where x.professional_id = p.professional_id order by x.created_at desc limit 1),
         (select round(avg(v.rating), 1) from public.reviews v where v.reviewed_user_id = p.professional_id and v.status = 'published'),
         count(distinct p.client_id),
         bool_or(p.client_id = auth.uid())
    from picked p
    join public.user_profiles profile on profile.user_id = p.professional_id
   group by p.professional_id, profile.display_name, profile.username, profile.avatar_url
   order by count(distinct p.client_id) desc, profile.display_name
   limit 50
$$;

create function public.remove_my_recommendation(p_community_id uuid, p_professional_id uuid) returns void
language sql volatile security definer set search_path = ''
as $$
  delete from public.community_recommendations r using public.orders o
   where o.id = r.order_id and r.community_id = p_community_id
     and o.professional_id = p_professional_id and o.client_id = auth.uid()
$$;

revoke all on function public.recommendable_communities(), public.recommend_to_neighbors(uuid, uuid),
  public.list_community_recommendations(uuid), public.remove_my_recommendation(uuid, uuid) from public, anon;
grant execute on function public.recommendable_communities(), public.recommend_to_neighbors(uuid, uuid),
  public.list_community_recommendations(uuid), public.remove_my_recommendation(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
