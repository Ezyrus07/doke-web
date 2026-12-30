-- Aviso de resposta: quem é avisado e quem não é. Roda depois da migração 20261230320000.
-- Usa uma publicação e três contas que já existem; o rollback desfaz tudo.
begin;
do $$
declare
  v_post uuid;
  v_owner uuid;
  v_ana uuid;
  v_bia uuid;
  v_top uuid;
  v_link text;
  v_total integer;
begin
  if has_function_privilege('authenticated', 'public.notify_portfolio_reply()', 'execute')
     or has_function_privilege('anon', 'public.notify_portfolio_reply()', 'execute') then
    raise exception 'o aviso de resposta não pode ser chamado direto';
  end if;

  select id, professional_id into v_post, v_owner from public.professional_portfolio_posts limit 1;
  select id into v_ana from public.users where id <> v_owner and status = 'active' limit 1;
  select id into v_bia from public.users where id not in (v_owner, v_ana) and status = 'active' limit 1;
  if v_post is null or v_bia is null then
    raise exception 'faltam uma publicação e três contas para o teste';
  end if;
  v_link := 'index.html?publicacao=' || v_post;
  delete from public.notifications where target_url = v_link;

  insert into public.professional_portfolio_comments (post_id, author_id, body)
    values (v_post, v_ana, 'comentário') returning id into v_top;
  insert into public.professional_portfolio_comments (post_id, author_id, body, parent_id)
    values (v_post, v_ana, 'respondo a mim', v_top);
  select count(*) into v_total from public.notifications where target_url = v_link and type = 'publication_reply';
  if v_total <> 0 then raise exception 'responder a si mesmo não avisa ninguém'; end if;

  insert into public.professional_portfolio_comments (post_id, author_id, body, parent_id)
    values (v_post, v_bia, 'resposta', v_top);
  insert into public.professional_portfolio_comments (post_id, author_id, body, parent_id)
    values (v_post, v_bia, 'outra', v_top);
  select count(*) into v_total from public.notifications
    where target_url = v_link and type = 'publication_reply' and user_id = v_ana;
  if v_total <> 1 then raise exception 'quem comentou devia ter um aviso, tem %', v_total; end if;

  insert into public.professional_portfolio_comments (post_id, author_id, body, parent_id)
    values (v_post, v_owner, 'do dono', v_top);
  select count(*) into v_total from public.notifications
    where target_url = v_link and type = 'publication_reply' and user_id = v_bia;
  if v_total <> 1 then raise exception 'quem já respondeu devia ter um aviso, tem %', v_total; end if;
  select count(*) into v_total from public.notifications
    where target_url = v_link and type = 'publication_reply' and user_id = v_owner;
  if v_total <> 0 then raise exception 'o dono já tem o aviso de comentário'; end if;
end;
$$;
rollback;
