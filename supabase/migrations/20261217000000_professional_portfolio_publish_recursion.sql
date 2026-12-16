-- Publicar falhava com "infinite recursion": a regra de envio consulta o arquivo, cuja regra consulta
-- as publicações, e o "(select ...)" na regra de leitura fazia o Postgres ver um ciclo. Sem ele, a regra é a mesma.
alter policy portfolio_posts_read on public.professional_portfolio_posts
  using (hidden_at is null or professional_id = auth.uid() or public.is_admin_or_moderator());
