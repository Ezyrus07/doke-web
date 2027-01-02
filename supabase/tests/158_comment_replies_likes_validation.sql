-- Respostas, curtidas e corte de vídeo: estrutura e permissões.
-- Roda depois das migrações 20261230300000 e 20261230310000; não grava nada.
begin;
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.professional_portfolio_comment_likes'::regclass) then
    raise exception 'curtidas de comentário sem RLS';
  end if;
  if has_table_privilege('anon', 'public.professional_portfolio_comment_likes', 'select')
     or has_column_privilege('anon', 'public.professional_portfolio_comment_likes', 'comment_id', 'insert')
     or has_column_privilege('authenticated', 'public.professional_portfolio_comment_likes', 'user_id', 'insert') then
    raise exception 'curtida de comentário com permissão a mais';
  end if;
  if not has_function_privilege('anon', 'public.portfolio_comment_likes(uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.portfolio_comment_parent()', 'execute')
     or has_function_privilege('anon', 'public.portfolio_video_trim()', 'execute')
     or not has_function_privilege('authenticated', 'public.portfolio_video_trim()', 'execute') then
    raise exception 'permissões das funções erradas';
  end if;
  if (select count(*) from pg_policies where tablename = 'professional_portfolio_comment_likes') <> 3 then
    raise exception 'regras das curtidas faltando';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'portfolio_comment_parent') then
    raise exception 'gatilho da resposta faltando';
  end if;
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'professional_portfolio_posts_video_frame_check'))
     not like '%-[0-9]%' then
    raise exception 'o banco não aceita o trecho do vídeo';
  end if;
end;
$$;
rollback;
