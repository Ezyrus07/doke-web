-- Kontrat — conta que não está ativa (suspensa, banida, excluída ou pendente) não entra em comunidade pública
-- nem publica ou edita publicação. Causa: public.current_user_role() já devolve 'guest' para conta não ativa,
-- e criar comunidade e entrar por código já conferem isso, mas as políticas de entrar direto, de publicar e de
-- editar a própria publicação não usavam a função. Achado na revisão de segurança e provado no banco de teste.
-- Só acrescenta "current_user_role() <> 'guest'" ao que já existia; o resto de cada regra fica igual.
-- Sair da comunidade e apagar a própria publicação continuam permitidos de propósito.
-- Reversão: alter policy com as mesmas expressões, sem a última condição.
begin;

alter policy community_members_join_insert on public.community_members
  with check (
    user_id = (select auth.uid())
    and role = 'member'
    and public.current_user_role() <> 'guest'
    and exists (select 1 from public.communities c
      where c.id = community_members.community_id and c.visibility = 'public')
    and not private.is_community_banned(community_id, user_id)
  );

alter policy community_posts_member_insert on public.community_posts
  with check (
    author_id = (select auth.uid())
    and status = 'published'
    and public.current_user_role() <> 'guest'
    and (private.is_community_member(community_id, (select auth.uid()))
      or private.is_community_manager(community_id, (select auth.uid())))
  );

alter policy community_posts_author_update on public.community_posts
  with check (
    author_id = (select auth.uid())
    and status = 'published'
    and public.current_user_role() <> 'guest'
    and (private.is_community_member(community_id, (select auth.uid()))
      or private.is_community_manager(community_id, (select auth.uid())))
  );

commit;
