-- Kontrat — comunidades: a pessoa logada descobre se foi banida de uma comunidade, para a tela não oferecer "Participar".
-- Responde só sobre a própria pessoa; não lista banidos nem diz quem baniu. As regras de entrada continuam as mesmas.
-- Reversão: drop function public.my_community_ban(uuid);
begin;

create function public.my_community_ban(p_community_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and private.is_community_banned(p_community_id, auth.uid())
$$;
revoke all on function public.my_community_ban(uuid) from public, anon;
grant execute on function public.my_community_ban(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
