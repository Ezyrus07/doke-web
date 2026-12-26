-- Publicação só com imagem, como no Mensagens. Sem imagem, ou com enquete, o texto continua obrigatório.
-- Reversão: apagar antes as publicações sem texto e recriar community_posts_body_length (between 1 and 2000).
begin;

alter table public.community_posts drop constraint community_posts_body_length;
alter table public.community_posts add constraint community_posts_body_length check (
  char_length(btrim(body)) <= 2000
  and (char_length(btrim(body)) >= 1 or (image_path is not null and poll_options is null))
);

commit;
