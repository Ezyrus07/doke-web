-- Kontrat — comunidades: categoria de serviço opcional, escolhida pelo dono, para levar aos anúncios dela.
-- A lista é a mesma do formulário de anúncio. Quem vê a comunidade lê a categoria; só o dono muda.
-- Reversão: drop function public.community_service_category(uuid), public.set_community_service_category(uuid, text);
-- alter table public.communities drop column service_category.
begin;

alter table public.communities add column service_category text
  check (service_category in ('Pintura', 'Elétrica', 'Encanador', 'Limpeza', 'Reformas', 'Tecnologia', 'Beleza', 'Aulas', 'Frete'));

create function public.community_service_category(p_community_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select c.service_category from public.communities c
   where c.id = p_community_id
     and (c.visibility = 'public' or private.is_community_member(c.id, auth.uid()))
$$;
revoke all on function public.community_service_category(uuid) from public;
grant execute on function public.community_service_category(uuid) to anon, authenticated;

-- Texto vazio ou nulo tira a ligação.
create function public.set_community_service_category(p_community_id uuid, p_category text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  update public.communities set service_category = nullif(btrim(coalesce(p_category, '')), '')
   where id = p_community_id and owner_id = uid;
  if not found then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
end $$;
revoke all on function public.set_community_service_category(uuid, text) from public, anon;
grant execute on function public.set_community_service_category(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
