-- Aviso de curtida: um só por publicação, somando as pessoas. Roda depois da migração 20261230330000.
-- Usa uma publicação e três contas que já existem; o rollback desfaz tudo.
begin;
do $$
declare
  v_post uuid;
  v_owner uuid;
  v_ana uuid;
  v_bia uuid;
  v_link text;
  v_total integer;
  v_body text;
begin
  if has_function_privilege('authenticated', 'public.notify_portfolio_like()', 'execute')
     or has_function_privilege('anon', 'public.notify_portfolio_like()', 'execute') then
    raise exception 'o aviso de curtida não pode ser chamado direto';
  end if;

  select id, professional_id into v_post, v_owner from public.professional_portfolio_posts limit 1;
  select id into v_ana from public.users where id <> v_owner and status = 'active' limit 1;
  select id into v_bia from public.users where id not in (v_owner, v_ana) and status = 'active' limit 1;
  if v_post is null or v_bia is null then
    raise exception 'faltam uma publicação e três contas para o teste';
  end if;
  v_link := 'index.html?publicacao=' || v_post;
  delete from public.professional_portfolio_likes where post_id = v_post;
  delete from public.notifications where target_url = v_link;

  insert into public.professional_portfolio_likes (post_id, user_id) values (v_post, v_owner);
  select count(*) into v_total from public.notifications where target_url = v_link and type = 'publication_like';
  if v_total <> 0 then raise exception 'curtir a própria publicação não avisa'; end if;

  insert into public.professional_portfolio_likes (post_id, user_id) values (v_post, v_ana);
  insert into public.professional_portfolio_likes (post_id, user_id) values (v_post, v_bia);
  select count(*), max(body) into v_total, v_body from public.notifications
    where target_url = v_link and type = 'publication_like' and user_id = v_owner;
  if v_total <> 1 then raise exception 'as curtidas cabem em um aviso só, há %', v_total; end if;
  if v_body not like '% e mais 1 pessoa curtiram %' then raise exception 'o aviso não somou: %', v_body; end if;

  update public.notifications set read_at = now() where target_url = v_link and user_id = v_owner;
  delete from public.professional_portfolio_likes where post_id = v_post and user_id = v_bia;
  insert into public.professional_portfolio_likes (post_id, user_id) values (v_post, v_bia);
  select count(*) into v_total from public.notifications
    where target_url = v_link and type = 'publication_like' and read_at is null;
  if v_total <> 0 then raise exception 'descurtir e curtir de novo não avisa outra vez'; end if;

  -- Vale também para quem curtiu antes da última pessoa.
  delete from public.professional_portfolio_likes where post_id = v_post and user_id = v_ana;
  insert into public.professional_portfolio_likes (post_id, user_id) values (v_post, v_ana);
  select count(*) into v_total from public.notifications
    where target_url = v_link and type = 'publication_like' and read_at is null;
  if v_total <> 0 then raise exception 'quem curtiu antes também não repete o aviso'; end if;

  if has_table_privilege('authenticated', 'public.portfolio_like_notices', 'select')
     or has_table_privilege('anon', 'public.portfolio_like_notices', 'select') then
    raise exception 'o registro de quem já foi avisado é só do banco';
  end if;
end;
$$;
rollback;
