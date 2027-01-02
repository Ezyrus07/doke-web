-- Kontrat — comunidades: regras da comunidade.
-- O dono e os moderadores escrevem a lista; quem pode ver a comunidade lê. Só por funções: a tabela não tem acesso direto pela API.
-- Reversão: drop function public.list_community_rules(uuid); drop function public.save_community_rules(uuid, jsonb);
--   drop table public.community_rules;
begin;

create table public.community_rules (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  sort_order int not null check (sort_order between 1 and 15),
  title text not null check (char_length(title) between 3 and 80),
  body text check (body is null or char_length(body) <= 500),
  created_at timestamptz not null default now(),
  unique (community_id, sort_order)
);

-- RLS ligada e nenhuma política: nem anon nem authenticated leem ou escrevem direto; só as funções abaixo (security definer).
alter table public.community_rules enable row level security;
revoke all on public.community_rules from public, anon, authenticated;

-- Leitura: comunidade pública para qualquer pessoa; privada só para membros (ou equipe do site, como nas outras leituras).
create function public.list_community_rules(p_community_id uuid)
returns table (sort_order int, title text, body text)
language sql stable security definer set search_path = ''
as $$
  select r.sort_order, r.title, r.body
    from public.community_rules r
    join public.communities c on c.id = r.community_id
   where r.community_id = p_community_id
     and (c.visibility = 'public' or private.is_community_member(c.id, auth.uid()))
   order by r.sort_order
$$;

-- Escrita: troca a lista inteira de uma vez (as regras são poucas e a ordem importa). Dono, moderador ou equipe; conta ativa.
-- p_rules é um array JSON de { "title": "...", "body": "..." }; lista vazia apaga todas as regras.
create function public.save_community_rules(p_community_id uuid, p_rules jsonb) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); item jsonb; v_title text; v_body text; n int := 0;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if public.current_user_role() = 'guest' or not private.is_community_manager(p_community_id, uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_rules is null or jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) > 15 then
    raise exception 'DOKE_COMMUNITY_INVALID_RULES' using errcode = '22023'; end if;
  -- Trava a comunidade para duas gravações ao mesmo tempo não misturarem as listas.
  perform 1 from public.communities where id = p_community_id for update;
  if not found then raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;

  delete from public.community_rules where community_id = p_community_id;
  for item in select * from jsonb_array_elements(p_rules) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'title') is distinct from 'string'
       or coalesce(jsonb_typeof(item -> 'body'), 'null') not in ('string', 'null') then
      raise exception 'DOKE_COMMUNITY_INVALID_RULES' using errcode = '22023'; end if;
    v_title := btrim(item ->> 'title');
    v_body := nullif(btrim(coalesce(item ->> 'body', '')), '');
    if char_length(v_title) not between 3 and 80 or (v_body is not null and char_length(v_body) > 500) then
      raise exception 'DOKE_COMMUNITY_INVALID_RULES' using errcode = '22023'; end if;
    n := n + 1;
    insert into public.community_rules(community_id, sort_order, title, body) values (p_community_id, n, v_title, v_body);
  end loop;
end $$;

revoke all on function public.list_community_rules(uuid) from public;
revoke all on function public.save_community_rules(uuid, jsonb) from public, anon;
grant execute on function public.list_community_rules(uuid) to anon, authenticated;
grant execute on function public.save_community_rules(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
