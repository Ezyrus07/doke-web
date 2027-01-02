-- Kontrat — comunidades, etapa 2b: o dono edita nome, descrição e assunto, e exclui a comunidade.
-- Reversão: drop function public.update_community(uuid, text, text, text); drop function public.delete_community(uuid);
begin;

create function public.update_community(p_community_id uuid, p_name text, p_description text, p_category text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_name text := btrim(coalesce(p_name, '')); v_desc text := nullif(btrim(coalesce(p_description, '')), '');
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.is_community_owner_or_staff(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_name) not between 3 and 60 then raise exception 'DOKE_COMMUNITY_INVALID_NAME' using errcode = '22023'; end if;
  if v_desc is not null and char_length(v_desc) > 500 then raise exception 'DOKE_COMMUNITY_INVALID_NAME' using errcode = '22023'; end if;
  if p_category not in ('condominios', 'reforma', 'servicos', 'tecnologia', 'dicas') then
    raise exception 'DOKE_COMMUNITY_INVALID_CATEGORY' using errcode = '22023'; end if;
  update public.communities set name = v_name, description = v_desc, category = p_category where id = p_community_id;
  if not found then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
end $$;

create function public.delete_community(p_community_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not private.is_community_owner_or_staff(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  delete from public.communities where id = p_community_id;
end $$;

revoke all on function public.update_community(uuid, text, text, text) from public, anon;
revoke all on function public.delete_community(uuid) from public, anon;
grant execute on function public.update_community(uuid, text, text, text) to authenticated;
grant execute on function public.delete_community(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
