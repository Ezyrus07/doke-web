-- Kontrat — comunidades: o dono escreve a mensagem de boas-vindas mostrada a quem entra.
-- Só o dono grava; só membro lê. Sem mensagem, a tela usa o texto padrão.
-- Reversão: drop function public.get_community_welcome(uuid), public.set_community_welcome(uuid, text);
-- drop table public.community_welcome.
begin;

create table public.community_welcome (
  community_id uuid primary key references public.communities(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 500),
  updated_at timestamptz not null default now()
);
alter table public.community_welcome enable row level security;
revoke all on table public.community_welcome from anon, authenticated;

create function public.get_community_welcome(p_community_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select w.message from public.community_welcome w
   where w.community_id = p_community_id
     and exists (select 1 from public.community_members m where m.community_id = w.community_id and m.user_id = auth.uid())
$$;
revoke all on function public.get_community_welcome(uuid) from public, anon;
grant execute on function public.get_community_welcome(uuid) to authenticated;

-- Texto vazio volta ao padrão.
create function public.set_community_welcome(p_community_id uuid, p_message text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_message text := btrim(coalesce(p_message, ''));
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not exists (select 1 from public.communities where id = p_community_id and owner_id = uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if char_length(v_message) > 500 then raise exception 'DOKE_COMMUNITY_INVALID_WELCOME' using errcode = '22023'; end if;
  if v_message = '' then
    delete from public.community_welcome where community_id = p_community_id;
  else
    insert into public.community_welcome (community_id, message) values (p_community_id, v_message)
    on conflict (community_id) do update set message = excluded.message, updated_at = now();
  end if;
end $$;
revoke all on function public.set_community_welcome(uuid, text) from public, anon;
grant execute on function public.set_community_welcome(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
