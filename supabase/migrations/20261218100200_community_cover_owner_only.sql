-- Kontrat — a capa da comunidade passa a ser do dono apenas (decisão do produto em 17/12/2026).
-- Antes: dono ou moderação da plataforma (a mesma regra de update_community). Agora: só quem é owner_id.
-- O que muda:
--   * private.can_manage_community_cover: usada pelas políticas de envio, leitura da capa e apagar arquivo;
--   * public.set_community_cover: grava ou remove o caminho da capa.
-- A tela já mostrava Editar só ao dono; aqui o servidor passa a recusar também a moderação da plataforma.
-- Leitura: o dono continua vendo a capa de comunidade privada (é membro e dono); membros idem.
-- Reversão: recriar as duas funções com private.is_community_owner_or_staff, como em 20261218100000_community_cover.sql.
begin;

create or replace function private.can_manage_community_cover(p_folder text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
    and p_folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and exists (select 1 from public.communities c where c.id = p_folder::uuid and c.owner_id = auth.uid())
$$;

create or replace function public.set_community_cover(p_community_id uuid, p_path text) returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); v_old text;
begin
  if uid is null then raise exception 'DOKE_AUTH_REQUIRED' using errcode = '28000'; end if;
  if not exists (select 1 from public.communities c where c.id = p_community_id and c.owner_id = uid) then
    raise exception 'DOKE_COMMUNITY_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_path is not null and (
       p_path !~ ('^' || p_community_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'community-covers' and o.name = p_path)
     ) then
    raise exception 'DOKE_COMMUNITY_INVALID_COVER' using errcode = '22023'; end if;
  select c.cover_path into v_old from public.communities c where c.id = p_community_id for update;
  update public.communities set cover_path = p_path where id = p_community_id;
  return v_old;
end $$;

notify pgrst, 'reload schema';
commit;
