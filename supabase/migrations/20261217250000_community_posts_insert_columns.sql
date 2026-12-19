-- Kontrat — comunidades: revisão de segurança.
-- 1) Quem publica só pode escolher comunidade, texto e título. Antes, o INSERT direto aceitava pinned_at e created_at,
--    e um membro podia fixar a própria publicação ou jogá-la para o topo com data no futuro.
-- 2) O aviso de remoção não é criado para quem está sendo apagado junto com a conta (a chave estrangeira quebraria a exclusão).
-- Reversão: grant insert on public.community_posts to authenticated; recriar private.notify_community_removal como na migration 20261217240000.
begin;

revoke insert on public.community_posts from authenticated;
grant insert (community_id, author_id, body, title, status) on public.community_posts to authenticated;

create or replace function private.notify_community_removal() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_name text;
begin
  if auth.uid() is not null and auth.uid() is distinct from old.user_id
     and exists (select 1 from public.users u where u.id = old.user_id) then
    select name into v_name from public.communities where id = old.community_id;
    if v_name is not null then
      insert into public.notifications (user_id, actor_id, type, category, title, body, target_url, action_label)
      values (old.user_id, auth.uid(), 'community_removal', 'system', 'Você saiu da comunidade',
              'Você foi removido de ' || v_name || '.', 'comunidade.html', 'Ver comunidades');
    end if;
  end if;
  return null;
end $$;

commit;
